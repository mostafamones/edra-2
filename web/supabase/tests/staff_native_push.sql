-- Staff account preferences and staff native push: grants, own-row RLS on staff_preferences, device
-- registration/transfer/unregistration, outbox enqueue with concern notifications, leased claims judged on
-- current state (read, deletion, mute, focus, removal, suspension, expiry, attempts) and on the recipient's
-- push preferences, outcome handling and global sign-out cleanup. CI runs this only on its disposable database.
begin;
create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Staff native push check failed: %', label; end if; end $$;
create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected rejection: %', expected using errcode = 'XX001';
exception when sqlstate 'XX001' then raise;
  when others then if sqlerrm not like expected then raise exception 'Expected %, got %', expected, sqlerrm; end if;
end $$;
create temporary table sp_ids(name text primary key, id uuid not null default gen_random_uuid());
insert into sp_ids(name) values ('owner'),('admin'),('member'),('mutee'),('spare'),('academy'),('thread'),
  ('m1'),('m2'),('m3'),('m4'),('m5'),('m6'),('m7'),('m8'),('tab');
grant select on pg_temp.sp_ids to authenticated, service_role;
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.sp_ids where name=label $$;
create function pg_temp.act(label text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', coalesce(pg_temp.id(label)::text,''), true)
$$;
create function pg_temp.send(actor text, message text, body text, mentions uuid[] default '{}') returns void language plpgsql as $$
begin
  perform pg_temp.act(actor);
  set local role authenticated;
  perform public.send_concern_message(pg_temp.id('academy'), pg_temp.id('thread'), pg_temp.id(message), body, null, mentions);
  reset role;
end $$;
create function pg_temp.claim() returns jsonb language plpgsql as $$
declare result jsonb;
begin
  set local role service_role;
  result := public.claim_staff_notification_deliveries(50);
  reset role;
  return result;
end $$;
create function pg_temp.token(label text) returns text language sql as $$ select md5(label) || md5(label || 'x') $$;
create function pg_temp.register(actor text, label text, platform text default 'ios', provider text default 'apns') returns jsonb language plpgsql as $$
declare result jsonb;
begin
  perform pg_temp.act(actor);
  set local role authenticated;
  result := public.register_staff_push_device(platform, provider, pg_temp.token(label), 'install-' || label);
  reset role;
  return result;
end $$;
-- Deliveries of one message for one recipient.
create function pg_temp.deliveries(p_recipient text, p_message text) returns setof public.staff_notification_deliveries language sql as $$
  select d.* from public.staff_notification_deliveries d join public.notifications n on n.id = d.notification_id
  where n.recipient_id = pg_temp.id(p_recipient) and n.message_id = pg_temp.id(p_message) $$;

-- Grants: devices, outbox and dispatch are service-only; preferences are own-row through RLS.
do $$ begin
  if has_table_privilege('authenticated','public.staff_push_devices','select')
    or has_table_privilege('authenticated','public.staff_notification_deliveries','select')
    or has_table_privilege('anon','public.staff_preferences','select')
    or has_table_privilege('authenticated','public.staff_preferences','delete')
    or not has_table_privilege('authenticated','public.staff_preferences','update')
    or has_function_privilege('authenticated','public.claim_staff_notification_deliveries(integer,text[])','execute')
    or has_function_privilege('authenticated','public.complete_staff_notification_delivery(uuid,text,integer,integer)','execute')
    or has_function_privilege('anon','public.register_staff_push_device(text,text,text,text)','execute')
    or not has_function_privilege('authenticated','public.register_staff_push_device(text,text,text,text)','execute')
    or not has_function_privilege('authenticated','public.unregister_staff_push_device(text)','execute')
    or not has_function_privilege('service_role','public.claim_staff_notification_deliveries(integer,text[])','execute')
    or has_function_privilege('authenticated','edra_private.staff_push_kind_enabled(uuid,text)','execute') then
    raise exception 'Staff native push check failed: grants';
  end if;
end $$;

insert into auth.users(id) select id from sp_ids where name in ('owner','admin','member','mutee','spare');
insert into public.academies(id,name,slug,icon,subject,created_by) values
 (pg_temp.id('academy'),'Staff push fixture','staff-push-'||pg_temp.id('academy'),'school','Math',pg_temp.id('owner'));
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
 (pg_temp.id('academy'),pg_temp.id('owner'),'owner',pg_temp.id('owner')),
 (pg_temp.id('academy'),pg_temp.id('admin'),'admin',pg_temp.id('owner')),
 (pg_temp.id('academy'),pg_temp.id('member'),'instructor',pg_temp.id('owner')),
 (pg_temp.id('academy'),pg_temp.id('mutee'),'instructor',pg_temp.id('owner')),
 (pg_temp.id('academy'),pg_temp.id('spare'),'instructor',pg_temp.id('owner'));

-- Preferences: own row only; another account sees and changes nothing.
select pg_temp.act('member');
set local role authenticated;
insert into public.staff_preferences(user_id, push_messages) values (pg_temp.id('member'), true);
select pg_temp.expect_error($$insert into public.staff_preferences(user_id) values (pg_temp.id('mutee'))$$, '%row-level security%');
reset role;
select pg_temp.act('mutee');
set local role authenticated;
select pg_temp.check((select count(*) from public.staff_preferences where user_id = pg_temp.id('member')) = 0, 'cross-account preference read');
update public.staff_preferences set push_messages = false where user_id = pg_temp.id('member');
reset role;
select pg_temp.check((select push_messages from public.staff_preferences where user_id = pg_temp.id('member')), 'cross-account preference update');
select pg_temp.check((select push_mentions and push_added from public.staff_preferences where user_id = pg_temp.id('member')), 'preference defaults on');
select pg_temp.check((select desktop_messages and desktop_mentions and desktop_added from public.staff_preferences where user_id = pg_temp.id('member')), 'desktop alert defaults on');

-- Devices: validation, idempotent re-registration, rotation by installation, transfer between accounts.
select pg_temp.check(pg_temp.register('member','member')->>'provider' = 'apns', 'register device');
select pg_temp.register('member','member');
select pg_temp.check((select count(*) from public.staff_push_devices where user_id = pg_temp.id('member')) = 1, 'idempotent registration');
select pg_temp.register('mutee','mutee','android','fcm');
select pg_temp.register('spare','spare');
select pg_temp.act('member');
set local role authenticated;
select pg_temp.expect_error($$select public.register_staff_push_device('ios','fcm',pg_temp.token('bad'),'install-bad')$$, 'validation');
select pg_temp.expect_error($$select public.register_staff_push_device('ios','apns','short','install-bad')$$, 'validation');
select pg_temp.expect_error($$select public.register_staff_push_device('ios','apns',pg_temp.token('bad'),'has space')$$, 'validation');
reset role;
select pg_temp.act('');
set local role authenticated;
select pg_temp.expect_error($$select public.register_staff_push_device('ios','apns',pg_temp.token('anon'),'install-anon')$$, 'not_authenticated');
reset role;

-- Enqueue: every concern notification queues one delivery per recipient device, never for the actor.
select pg_temp.act('admin');
set local role authenticated;
select public.create_concern(pg_temp.id('academy'),pg_temp.id('thread'),pg_temp.id('m1'),'Late fees','Opening for @member',
  array[pg_temp.id('member'),pg_temp.id('mutee')], false, array[pg_temp.id('member')]);
reset role;
select pg_temp.check((select count(*) from public.staff_notification_deliveries d join public.notifications n on n.id = d.notification_id
  where n.recipient_id = pg_temp.id('member')) = 2, 'added + mention queued for member device');
select pg_temp.check(not exists (select 1 from public.staff_notification_deliveries d join public.notifications n on n.id = d.notification_id
  where n.recipient_id = pg_temp.id('admin')), 'actor never queued');

-- Preference: push_added off skips "added" at claim time; mentions still go.
update public.staff_preferences set push_added = false where user_id = pg_temp.id('member');
create temporary table first_claim as select x from jsonb_array_elements(pg_temp.claim()) x;
grant select on pg_temp.first_claim to service_role;
select pg_temp.check(not exists (select 1 from first_claim where x->>'token' = pg_temp.token('member') and x->'notification'->>'kind' = 'concern_added'), 'push_added off');
select pg_temp.check(exists (select 1 from first_claim where x->>'token' = pg_temp.token('member') and x->'notification'->>'kind' = 'concern_mention'), 'mention pushed');
select pg_temp.check(exists (select 1 from first_claim where x->>'token' = pg_temp.token('mutee') and x->'notification'->>'kind' = 'concern_added'
  and x->>'platform' = 'android' and x->>'provider' = 'fcm'), 'added pushed by default');
select pg_temp.check((select bool_and(x->'notification'->>'concernTitle' = 'Late fees' and x->'notification'->>'academyId' = pg_temp.id('academy')::text
  and x->'notification'->>'concernId' = pg_temp.id('thread')::text) from first_claim), 'claim payload');
select pg_temp.check(jsonb_array_length(pg_temp.claim()) = 0, 'leased deliveries are not claimed twice');
select pg_temp.check((select count(*) from public.staff_notification_deliveries where status = 'skipped') = 1, 'preference skip finished as skipped');
-- Provider filter: only configured providers are claimed.
select pg_temp.send('admin','m2','Second');
set local role service_role;
select pg_temp.check(jsonb_array_length(public.claim_staff_notification_deliveries(50, array[]::text[])) = 0, 'no providers claims nothing');
select pg_temp.check((select bool_and(x->>'provider' = 'fcm') from jsonb_array_elements(public.claim_staff_notification_deliveries(50, array['fcm'])) x), 'provider filter');
reset role;
select pg_temp.check((select status from pg_temp.deliveries('member','m2')) = 'pending', 'other provider stays pending');

-- push_messages off skips ordinary messages but not mentions; mute and focus skip ordinary messages only.
update public.staff_preferences set push_messages = false where user_id = pg_temp.id('member');
create temporary table second_claim as select x from jsonb_array_elements(pg_temp.claim()) x;
grant select on pg_temp.second_claim to service_role;
select pg_temp.check(not exists (select 1 from second_claim where x->>'token' = pg_temp.token('member')), 'push_messages off');
update public.staff_preferences set push_messages = true, push_mentions = false where user_id = pg_temp.id('member');
select pg_temp.send('admin','m3','Mention @member', array[pg_temp.id('member')]);
select pg_temp.check(not exists (select 1 from jsonb_array_elements(pg_temp.claim()) x where x->>'token' = pg_temp.token('member')), 'push_mentions off');
update public.staff_preferences set push_mentions = true where user_id = pg_temp.id('member');

select pg_temp.act('member');
set local role authenticated;
select public.set_concern_muted(pg_temp.id('academy'),pg_temp.id('thread'),true);
reset role;
select pg_temp.send('admin','m4','Muted ordinary');
select pg_temp.check(not exists (select 1 from pg_temp.deliveries('member','m4')), 'mute suppresses ordinary notification');
select pg_temp.send('admin','m5','Muted mention @member', array[pg_temp.id('member')]);
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.claim()) x where x->>'token' = pg_temp.token('member')
  and x->'notification'->>'messageId' = pg_temp.id('m5')::text), 'mention bypasses mute');
select pg_temp.act('member');
set local role authenticated;
select public.set_concern_muted(pg_temp.id('academy'),pg_temp.id('thread'),false);
-- A web tab focused on the concern suppresses ordinary pushes until its heartbeat goes stale.
select public.set_concern_focus(pg_temp.id('academy'),pg_temp.id('thread'),pg_temp.id('tab'));
reset role;
select pg_temp.send('admin','m6','While focused');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(pg_temp.claim()) x where x->'notification'->>'messageId' = pg_temp.id('m6')::text
  and x->>'token' = pg_temp.token('member')), 'focus suppresses ordinary push');
select pg_temp.check((select status from pg_temp.deliveries('member','m6')) = 'skipped', 'focused delivery skipped');

-- Read and deleted work is skipped at claim time.
update edra_private.concern_focus set seen_at = clock_timestamp() - interval '46 seconds' where user_id = pg_temp.id('member');
select pg_temp.send('admin','m7','To be deleted');
select pg_temp.act('admin');
set local role authenticated;
select public.delete_concern_message(pg_temp.id('academy'),pg_temp.id('thread'),pg_temp.id('m7'));
reset role;
select pg_temp.check(not exists (select 1 from jsonb_array_elements(pg_temp.claim()) x where x->'notification'->>'messageId' = pg_temp.id('m7')::text), 'deleted message not pushed');

-- Outcomes: sent, retry honouring Retry-After, gone deletes the device and its queue; unknown ids are no-ops.
select pg_temp.send('admin','m8','Outcome');
create temporary table outcome2 as select x, o from jsonb_array_elements(pg_temp.claim()) with ordinality e(x, o);
grant select on pg_temp.outcome2 to service_role;
select pg_temp.check((select count(*) from outcome2) = 2, 'member and mutee devices claimed');
set local role service_role;
select public.complete_staff_notification_delivery((select (x->>'deliveryId')::uuid from outcome2 where x->>'token' = pg_temp.token('member')), 'retry', 503, 120);
select public.complete_staff_notification_delivery((select (x->>'deliveryId')::uuid from outcome2 where x->>'token' = pg_temp.token('mutee')), 'sent', 200);
select public.complete_staff_notification_delivery(gen_random_uuid(), 'sent', 200);
reset role;
select pg_temp.check((select status = 'pending' and attempts = 1 and next_attempt_at > clock_timestamp() + interval '100 seconds'
  from pg_temp.deliveries('member','m8')), 'retry honours Retry-After');
select pg_temp.check((select status = 'sent' from pg_temp.deliveries('mutee','m8')), 'sent recorded');
update public.staff_notification_deliveries set next_attempt_at = clock_timestamp() where id in (select id from pg_temp.deliveries('member','m8'));
create temporary table outcome3 as select x from jsonb_array_elements(pg_temp.claim()) x;
grant select on pg_temp.outcome3 to service_role;
set local role service_role;
select public.complete_staff_notification_delivery((select (x->>'deliveryId')::uuid from outcome3), 'gone', 410);
reset role;
select pg_temp.check(not exists (select 1 from public.staff_push_devices where user_id = pg_temp.id('member')), 'gone deletes device');

-- Suspension: work queued before revocation is skipped at claim time.
select pg_temp.register('member','member2');
insert into sp_ids(name) values ('m9');
select pg_temp.send('admin','m9','Before suspension');
select pg_temp.check(exists (select 1 from pg_temp.deliveries('mutee','m9')), 'queued before suspension');
update public.academy_memberships set suspended_at = now() where academy_id = pg_temp.id('academy') and user_id = pg_temp.id('mutee');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(pg_temp.claim()) x where x->>'token' = pg_temp.token('mutee')), 'suspended recipient not pushed');
-- Attempts and expiry.
insert into sp_ids(name) values ('m10');
select pg_temp.send('admin','m10','Expiring');
update public.staff_notification_deliveries set expires_at = clock_timestamp() - interval '1 second' where id in (select id from pg_temp.deliveries('member','m10'));
select pg_temp.check(jsonb_array_length(pg_temp.claim()) = 0, 'expired delivery not pushed');
select pg_temp.check((select status from pg_temp.deliveries('member','m10')) = 'skipped', 'expired delivery skipped');

-- Transfer: the same token registered by another account drops the previous owner's device and queue.
select pg_temp.register('spare','member2');
select pg_temp.check((select user_id from public.staff_push_devices where token = pg_temp.token('member2')) = pg_temp.id('spare'), 'token transferred');
select pg_temp.check(not exists (select 1 from public.staff_push_devices where user_id = pg_temp.id('member')), 'previous binding dropped');

-- Unregister and global sign-out.
select pg_temp.act('mutee');
set local role authenticated;
select pg_temp.check(public.unregister_staff_push_device('install-mutee'), 'unregister own device');
select pg_temp.check(not public.unregister_staff_push_device('install-spare'), 'cannot unregister another account device');
reset role;
select pg_temp.act('spare');
set local role authenticated;
select public.forget_push_subscriptions();
reset role;
select pg_temp.check(not exists (select 1 from public.staff_push_devices where user_id = pg_temp.id('spare')), 'sign-out forgets staff devices');

rollback;
