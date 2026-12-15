-- Developer data CLI: announcement scenarios in a registered synthetic academy (docs/technical/dev-data-cli.md).
-- Scoped like the other dev_* operations: the grant, run and academy are revalidated in this transaction and a retry
-- with the same key replays the receipt.
--
--   dev_announcement_as        runs one announcement command as a registered synthetic staff account (save as draft,
--                              schedule or publish; correct; withdraw; set a registered instructor's scope) through the
--                              same public functions as the app, so that account's role and instructor scope apply.
--   dev_run_staff              lists the run's registered staff accounts with their user ids.
--   dev_announcement_activity  sets read state and the reaction of registered synthetic students and their parent
--                              reports (by student record id), and of registered synthetic staff (by logical account
--                              id), on one published announcement. Only the named recipients change; their existing
--                              read state and reaction are replaced in place.
begin;

create function public.dev_announcement_as(
  p_grant_id uuid, p_token_hash text, p_project_ref text, p_key uuid, p_account text, p_command text, p_args jsonb, p_apply boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope jsonb;
  account edra_private.dev_accounts%rowtype;
  target edra_private.dev_accounts%rowtype;
  academy uuid;
  fingerprint text;
  replay jsonb;
  result jsonb;
  receipt jsonb;
  announcement uuid;
begin
  if p_apply is null or (p_apply and p_key is null) or p_account is null or p_args is null or jsonb_typeof(p_args) <> 'object'
    or p_command is null or p_command not in ('save', 'correct', 'withdraw', 'scope')
    or (p_command <> 'scope' and coalesce(p_args->>'announcementId', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  scope := edra_private.dev_cli_scope(p_grant_id, p_token_hash, p_project_ref, p_apply);
  academy := (scope->>'academy_id')::uuid;
  select * into account from edra_private.dev_accounts a where a.run_id = (scope->>'run_id')::uuid and a.logical_id = p_account
    and a.kind <> 'student' and a.state = 'loaded' and a.user_id is not null;
  if not found then raise exception using errcode = 'P0001', message = 'unregistered_account'; end if;
  if p_command = 'scope' then
    select * into target from edra_private.dev_accounts a where a.run_id = (scope->>'run_id')::uuid and a.logical_id = p_args->>'instructor'
      and a.kind = 'instructor' and a.state = 'loaded' and a.user_id is not null;
    if not found then raise exception using errcode = 'P0001', message = 'unregistered_account'; end if;
  end if;
  announcement := case when p_command <> 'scope' then (p_args->>'announcementId')::uuid end;
  fingerprint := md5(jsonb_build_array('announcement-as', p_account, p_command, p_args)::text);
  receipt := jsonb_build_object('operation', 'announcement-as', 'command', p_command, 'account', p_account, 'role', account.kind,
    'announcementId', announcement);
  if not p_apply then return receipt || jsonb_build_object('outcome', 'preview'); end if;

  perform pg_advisory_xact_lock(hashtextextended('dev_cli:' || (scope->>'developer_id') || ':' || p_key, 0));
  replay := edra_private.dev_cli_replay(scope, p_key, 'announcement-as', fingerprint);
  if replay is not null then return replay; end if;
  if p_command = 'save' and exists (select 1 from public.announcements a where a.id = announcement) then
    raise exception using errcode = 'P0001', message = 'existing_announcement';
  end if;
  if p_command in ('correct', 'withdraw') and not exists (select 1 from public.announcements a where a.id = announcement and a.academy_id = academy) then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;
  -- Act as the registered account; its membership, role and scope apply exactly as in the app.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', account.user_id)::text, true);
  perform set_config('request.jwt.claim.sub', account.user_id::text, true);
  begin
    result := case p_command
      when 'save' then public.save_announcement(academy, announcement, null, p_args->'announcement', coalesce(p_args->>'action', 'draft'),
        (p_args->>'scheduledFor')::timestamptz)
      when 'correct' then public.correct_announcement(academy, announcement, (select version from public.announcements where id = announcement),
        p_args->>'title', p_args->>'body')
      when 'withdraw' then public.withdraw_announcement(academy, announcement, (select version from public.announcements where id = announcement))
      else public.set_announcement_scope(academy, target.user_id, coalesce(p_args->'items', '[]'::jsonb))
    end;
  exception when sqlstate 'P0001' then
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    raise exception using errcode = 'P0001', message = 'announcement_' || sqlerrm;
  end;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return edra_private.dev_cli_record(scope, p_key, 'announcement-as',
    jsonb_build_object('announcement_id', announcement, 'instructor', p_args->>'instructor'), fingerprint,
    receipt || jsonb_build_object('outcome', 'applied', 'state', result->>'state', 'version', (result->>'version')::int,
      'scope', case when p_command = 'scope' then result->'items' end));
end $$;

create function public.dev_announcement_activity(
  p_grant_id uuid, p_token_hash text, p_project_ref text, p_key uuid, p_announcement_id uuid, p_entries jsonb, p_apply boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope jsonb;
  a public.announcements;
  fingerprint text;
  replay jsonb;
  receipt jsonb;
  e jsonb;
  key uuid;
  resolved jsonb;
begin
  if p_apply is null or (p_apply and p_key is null) or p_announcement_id is null or p_entries is null or jsonb_typeof(p_entries) <> 'array'
    or jsonb_array_length(p_entries) not between 1 and 500
    or exists (select 1 from jsonb_array_elements(p_entries) x where jsonb_typeof(x) <> 'object'
      or (x->>'kind') is null or (x->>'kind') not in ('student', 'parent', 'staff')
      or ((x->>'kind') = 'staff' and coalesce(x->>'account', '') !~ '^account:staff:[a-z0-9-]+$')
      or ((x->>'kind') <> 'staff' and coalesce(x->>'id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
      or jsonb_typeof(x->'read') is distinct from 'boolean'
      or (x->>'emoji' is not null and (char_length(x->>'emoji') not between 1 and 16 or (x->>'emoji') ~ '[[:space:][:cntrl:]]'))) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  scope := edra_private.dev_cli_scope(p_grant_id, p_token_hash, p_project_ref, p_apply);
  select * into a from public.announcements x where x.id = p_announcement_id and x.academy_id = (scope->>'academy_id')::uuid;
  if not found then raise exception using errcode = 'P0001', message = 'not_found'; end if;
  if a.state <> 'published' then raise exception using errcode = 'P0001', message = 'not_published'; end if;
  -- Resolve each entry to its recipient key: the registered student's record, or the registered staff account's user.
  select jsonb_agg(x || jsonb_build_object('key', case when x->>'kind' = 'staff' then d.user_id else d.annual_student_record_id end))
    into resolved
  from jsonb_array_elements(p_entries) x
  left join edra_private.dev_accounts d on d.run_id = (scope->>'run_id')::uuid and d.state = 'loaded'
    and case when x->>'kind' = 'staff' then d.kind <> 'student' and d.logical_id = x->>'account'
      else d.kind = 'student' and d.annual_student_record_id = (x->>'id')::uuid end;
  if exists (select 1 from jsonb_array_elements(resolved) x where x->>'key' is null) then
    raise exception using errcode = 'P0001', message = 'unregistered_student';
  end if;
  if (select count(distinct (x->>'kind', x->>'key')) from jsonb_array_elements(resolved) x) <> jsonb_array_length(resolved) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  if exists (select 1 from jsonb_array_elements(resolved) x where not exists (select 1 from public.announcement_recipients r
      where r.announcement_id = a.id and r.kind = x->>'kind' and r.recipient_key = (x->>'key')::uuid)) then
    raise exception using errcode = 'P0001', message = 'not_recipient';
  end if;
  fingerprint := md5(jsonb_build_array('announcement-activity', p_announcement_id, p_entries)::text);
  receipt := jsonb_build_object('operation', 'announcement-activity', 'announcementId', a.id, 'entries', jsonb_array_length(p_entries));
  if not p_apply then return receipt || jsonb_build_object('outcome', 'preview'); end if;

  perform pg_advisory_xact_lock(hashtextextended('dev_cli:' || (scope->>'developer_id') || ':' || p_key, 0));
  replay := edra_private.dev_cli_replay(scope, p_key, 'announcement-activity', fingerprint);
  if replay is not null then return replay; end if;
  -- Read receipts only move forward; the recipient guard lets this transaction reset this announcement's synthetic
  -- recipients to unread (edra.announcement_fixture), and nothing else.
  perform set_config('edra.announcement_fixture', a.id::text, true);
  for e in select value from jsonb_array_elements(resolved) loop
    key := (e->>'key')::uuid;
    update public.announcement_recipients set read_at = case when (e->>'read')::boolean then coalesce(read_at, clock_timestamp()) end
    where announcement_id = a.id and kind = e->>'kind' and recipient_key = key;
    perform edra_private.announcement_react(a.id, e->>'kind', key, e->>'emoji');
  end loop;
  perform set_config('edra.announcement_fixture', '', true);
  return edra_private.dev_cli_record(scope, p_key, 'announcement-activity', jsonb_build_object('announcement_id', a.id), fingerprint,
    receipt || jsonb_build_object('outcome', 'applied') || edra_private.announcement_reactions_json(a.id, 'staff', null));
end $$;

-- Registered staff accounts of a ready run with their user ids, for scope assignment and staff recipients.
create function public.dev_run_staff(p_run_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('logical_id', a.logical_id, 'role', a.kind, 'display_name', a.display_name, 'user_id', a.user_id)
    order by array_position(array['owner', 'head_admin', 'admin', 'instructor'], a.kind), a.logical_id), '[]'::jsonb)
  from edra_private.dev_accounts a join edra_private.dev_runs r on r.id = a.run_id
  where a.run_id = p_run_id and r.state = 'ready' and a.kind <> 'student' and a.state = 'loaded';
$$;

revoke all on function public.dev_run_staff(uuid) from public, anon, authenticated;
grant execute on function public.dev_run_staff(uuid) to service_role;

revoke all on function public.dev_announcement_as(uuid, text, text, uuid, text, text, jsonb, boolean),
  public.dev_announcement_activity(uuid, text, text, uuid, uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.dev_announcement_as(uuid, text, text, uuid, text, text, jsonb, boolean),
  public.dev_announcement_activity(uuid, text, text, uuid, uuid, jsonb, boolean) to service_role;

commit;
