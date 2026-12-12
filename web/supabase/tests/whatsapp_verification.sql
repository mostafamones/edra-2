-- Inbound WhatsApp verification: grants and RLS; inbound-first signup (no account before proof, claim
-- binding, per-requester limits without cross-requester supersession, proof supersedes other
-- registrations for the phone, single-use claim and release, confirmed accounts untouched,
-- pre-registered unconfirmed accounts taken over with sessions revoked, signed-in unconfirmed accounts
-- refused, verification window); parent challenges (confirmed accounts, same phone, completed setup,
-- cooldown, hourly limit, supersession); atomic consumption that sets only the bound student's parent
-- contact; exact sender, purpose binding, expiry, sender-mismatch lock, per-sender limit, cancellation,
-- single use and idempotent provider redelivery. Only the disposable GitHub Actions database.
begin;

create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'WhatsApp verification check failed: %', label; end if; end $$;
create function pg_temp.h(value text) returns text language sql as $$ select encode(sha256(convert_to(value, 'utf8')), 'hex') $$;

do $$ begin
  perform pg_temp.check(not has_table_privilege('authenticated', 'public.whatsapp_verification_challenges', 'select')
    and not has_table_privilege('anon', 'public.whatsapp_verification_challenges', 'select')
    and not has_table_privilege('authenticated', 'public.whatsapp_inbound_messages', 'select'), 'tables are service-only');
  perform pg_temp.check(not has_function_privilege('authenticated', 'public.consume_whatsapp_verification(text,text,text,text,timestamptz)', 'execute')
    and not has_function_privilege('anon', 'public.start_signup_whatsapp_verification(text,text,text,text,text)', 'execute')
    and not has_function_privilege('anon', 'public.signup_whatsapp_verification_status(uuid,text)', 'execute')
    and not has_function_privilege('anon', 'public.claim_signup_whatsapp_verification(uuid,text)', 'execute')
    and not has_function_privilege('authenticated', 'public.claim_signup_whatsapp_verification(uuid,text)', 'execute')
    and not has_function_privilege('authenticated', 'public.release_signup_whatsapp_verification(uuid,text)', 'execute')
    and not has_function_privilege('authenticated', 'public.start_parent_whatsapp_verification(uuid,text,text)', 'execute')
    and not has_function_privilege('authenticated', 'public.parent_whatsapp_verification_status(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.cancel_parent_whatsapp_verification(uuid,uuid)', 'execute')
    and not has_function_privilege('service_role', 'edra_private.open_whatsapp_challenge(text,uuid,text,text,text)', 'execute')
    and has_function_privilege('service_role', 'public.consume_whatsapp_verification(text,text,text,text,timestamptz)', 'execute')
    and has_function_privilege('service_role', 'public.start_signup_whatsapp_verification(text,text,text,text,text)', 'execute')
    and has_function_privilege('service_role', 'public.claim_signup_whatsapp_verification(uuid,text)', 'execute'), 'function grants');
end $$;

-- a1: unconfirmed pre-registration (someone else's password, never signed in). a2: unconfirmed but
-- has signed in. s1, s2: confirmed students in setup (s1's phone is also a registered number). s3:
-- setup already complete.
insert into auth.users (id, phone, phone_confirmed_at, last_sign_in_at, raw_user_meta_data) values
  ('7a111111-1111-4111-8111-111111111111', '201290000901', null, null, '{"full_name":"Squatter"}'),
  ('7a555555-5555-4555-8555-555555555555', '201290000905', null, now(), '{"full_name":"Signed In"}');
insert into auth.users (id, phone, phone_confirmed_at, raw_user_meta_data) values
  ('7a222222-2222-4222-8222-222222222222', '201290000902', now(), '{"full_name":"Student One"}'),
  ('7a333333-3333-4333-8333-333333333333', '201290000903', now(), '{"full_name":"Student Two"}'),
  ('7a444444-4444-4444-8444-444444444444', '201290000904', now(), '{"full_name":"Student Done"}');
insert into public.student_profiles (user_id, parent_phone, parent_phone_verified_at, level_id)
select '7a444444-4444-4444-8444-444444444444', '+201290000999', now(), (select id from public.global_levels limit 1);

do $$
declare
  a1 constant uuid := '7a111111-1111-4111-8111-111111111111';
  s1 constant uuid := '7a222222-2222-4222-8222-222222222222';
  s2 constant uuid := '7a333333-3333-4333-8333-333333333333';
  s3 constant uuid := '7a444444-4444-4444-8444-444444444444';
  a2 constant uuid := '7a555555-5555-4555-8555-555555555555';
  r jsonb;
  attacker_id uuid;
  victim_id uuid;
  id_c uuid;
  parent_id uuid;
  rq_a constant text := pg_temp.h('requester-a');
  rq_v constant text := pg_temp.h('requester-v');
begin
  -- Opening signup challenges creates no account and does not consult existing ones.
  perform pg_temp.check(public.start_signup_whatsapp_verification('201290000920', 'A', pg_temp.h('x'), pg_temp.h('c'), rq_a) ->> 'status' = 'invalid', 'phone format');
  perform pg_temp.check(public.start_signup_whatsapp_verification('+201290000920', ' ', pg_temp.h('x'), pg_temp.h('c'), rq_a) ->> 'status' = 'invalid', 'name required');
  -- Pre-registration race: the attacker starts a registration for the victim's (new) number first.
  r := public.start_signup_whatsapp_verification('+201290000920', 'Attacker', pg_temp.h('tok-a'), pg_temp.h('claim-a'), rq_a);
  perform pg_temp.check(r ->> 'status' = 'started', 'signup challenge opens');
  attacker_id := (r ->> 'id')::uuid;
  perform pg_temp.check(not exists (select 1 from auth.users where phone = '201290000920'), 'no Auth account before proof');
  perform pg_temp.check(public.start_signup_whatsapp_verification('+201290000920', 'Attacker', pg_temp.h('tok-a2'), pg_temp.h('claim-a2'), rq_a) ->> 'status' = 'cooldown', 'requester cooldown');
  -- The victim's own registration is not blocked or superseded by the attacker's.
  r := public.start_signup_whatsapp_verification('+201290000920', 'Victim', pg_temp.h('tok-v'), pg_temp.h('claim-v'), rq_v);
  perform pg_temp.check(r ->> 'status' = 'started', 'another requester opens its own challenge');
  victim_id := (r ->> 'id')::uuid;
  perform pg_temp.check(public.signup_whatsapp_verification_status(attacker_id, pg_temp.h('claim-a')) ->> 'status' = 'pending', 'attacker challenge still pending');

  -- Claim-gated status and claim.
  perform pg_temp.check(public.signup_whatsapp_verification_status(victim_id, pg_temp.h('claim-a')) ->> 'status' = 'not_found', 'other claim reads nothing');
  perform pg_temp.check(public.claim_signup_whatsapp_verification(victim_id, pg_temp.h('claim-v')) ->> 'status' = 'pending', 'unverified cannot be claimed');

  -- Purpose binding: a signup token presented as a parent token is unknown.
  perform pg_temp.check(public.consume_whatsapp_verification('wamid.p0', '201290000920', 'parent_phone', pg_temp.h('tok-v'), now()) ->> 'outcome' = 'unknown', 'purpose is bound');
  -- Wrong sender counts an attempt and proves nothing.
  perform pg_temp.check(public.consume_whatsapp_verification('wamid.a1', '201290000888', 'account_signup', pg_temp.h('tok-v'), now()) ->> 'outcome' = 'sender_mismatch', 'sender must match');
  perform pg_temp.check(public.signup_whatsapp_verification_status(victim_id, pg_temp.h('claim-v')) ->> 'status' = 'pending', 'mismatch verifies nothing');

  -- The phone owner sends the victim's message: only that registration is verified; the attacker's stops.
  r := public.consume_whatsapp_verification('wamid.a2', '201290000920', 'account_signup', pg_temp.h('tok-v'), now());
  perform pg_temp.check(r ->> 'outcome' = 'verified' and r ->> 'userId' is null, 'signup verified without an account');
  perform pg_temp.check(not exists (select 1 from auth.users where phone = '201290000920'), 'consumption creates no account');
  perform pg_temp.check(public.signup_whatsapp_verification_status(attacker_id, pg_temp.h('claim-a')) ->> 'status' = 'superseded', 'proof supersedes other registrations');
  perform pg_temp.check(public.claim_signup_whatsapp_verification(attacker_id, pg_temp.h('claim-a')) ->> 'status' = 'superseded', 'attacker cannot claim');
  perform pg_temp.check(public.consume_whatsapp_verification('wamid.a3', '201290000920', 'account_signup', pg_temp.h('tok-a'), now()) ->> 'outcome' = 'superseded', 'attacker token no longer verifies');

  -- Redelivery returns the first outcome; another message cannot reuse the challenge.
  r := public.consume_whatsapp_verification('wamid.a2', '201290000920', 'account_signup', pg_temp.h('tok-v'), now());
  perform pg_temp.check(r ->> 'outcome' = 'verified' and (r ->> 'duplicate')::boolean, 'redelivery is idempotent');
  perform pg_temp.check((select count(*) = 1 from public.whatsapp_inbound_messages where message_id = 'wamid.a2'), 'one inbound row');
  perform pg_temp.check(public.consume_whatsapp_verification('wamid.a4', '201290000920', 'account_signup', pg_temp.h('tok-v'), now()) ->> 'outcome' = 'used', 'single use');

  -- Only the victim's claim completes, once; a failed Auth write may release it.
  perform pg_temp.check(public.claim_signup_whatsapp_verification(victim_id, pg_temp.h('claim-a')) ->> 'status' = 'not_found', 'wrong claim cannot complete');
  r := public.claim_signup_whatsapp_verification(victim_id, pg_temp.h('claim-v'));
  perform pg_temp.check(r ->> 'status' = 'create' and r ->> 'phone' = '+201290000920' and r ->> 'fullName' = 'Victim', 'claim holder creates the account');
  perform pg_temp.check(public.claim_signup_whatsapp_verification(victim_id, pg_temp.h('claim-v')) ->> 'status' = 'completed', 'claim is single use');
  perform pg_temp.check(not public.release_signup_whatsapp_verification(victim_id, pg_temp.h('claim-a')), 'release needs the claim');
  perform pg_temp.check(public.release_signup_whatsapp_verification(victim_id, pg_temp.h('claim-v')), 'release after a failed write');
  perform pg_temp.check(public.claim_signup_whatsapp_verification(victim_id, pg_temp.h('claim-v')) ->> 'status' = 'create', 'released claim retries');

  -- Pre-registered unconfirmed account (someone else's password): the proven owner takes it over.
  insert into auth.sessions (id, user_id) values ('7a666666-6666-4666-8666-666666666666', a1);
  r := public.start_signup_whatsapp_verification('+201290000901', 'Real Owner', pg_temp.h('tok-o'), pg_temp.h('claim-o'), pg_temp.h('requester-o'));
  id_c := (r ->> 'id')::uuid;
  perform pg_temp.check(public.consume_whatsapp_verification('wamid.o1', '201290000901', 'account_signup', pg_temp.h('tok-o'), now()) ->> 'outcome' = 'verified', 'owner verified');
  perform pg_temp.check((select phone_confirmed_at is null from auth.users where id = a1), 'proof alone confirms no existing account');
  r := public.claim_signup_whatsapp_verification(id_c, pg_temp.h('claim-o'));
  perform pg_temp.check(r ->> 'status' = 'replace' and r ->> 'userId' = a1::text, 'unconfirmed account taken over');
  perform pg_temp.check(not exists (select 1 from auth.sessions where user_id = a1), 'pre-registered sessions revoked');
  perform pg_temp.check((select full_name = 'Real Owner' from public.profiles where id = a1), 'profile name replaced');

  -- A confirmed account is never touched.
  r := public.start_signup_whatsapp_verification('+201290000902', 'Someone', pg_temp.h('tok-s'), pg_temp.h('claim-s'), pg_temp.h('requester-s'));
  id_c := (r ->> 'id')::uuid;
  perform public.consume_whatsapp_verification('wamid.s1', '201290000902', 'account_signup', pg_temp.h('tok-s'), now());
  perform pg_temp.check(public.claim_signup_whatsapp_verification(id_c, pg_temp.h('claim-s')) ->> 'status' = 'already_registered', 'confirmed account untouched');
  perform pg_temp.check((select full_name = 'Student One' from public.profiles where id = s1), 'confirmed profile untouched');

  -- An unconfirmed account that has signed in is refused.
  r := public.start_signup_whatsapp_verification('+201290000905', 'Other', pg_temp.h('tok-c'), pg_temp.h('claim-c'), pg_temp.h('requester-c'));
  id_c := (r ->> 'id')::uuid;
  perform public.consume_whatsapp_verification('wamid.c1', '201290000905', 'account_signup', pg_temp.h('tok-c'), now());
  perform pg_temp.check(public.claim_signup_whatsapp_verification(id_c, pg_temp.h('claim-c')) ->> 'status' = 'conflict', 'signed-in unconfirmed account refused');
  perform pg_temp.check((select full_name = 'Signed In' from public.profiles where id = a2), 'refused profile untouched');

  -- A later proof replaces an earlier unused one; a stale verification expires.
  r := public.start_signup_whatsapp_verification('+201290000930', 'First', pg_temp.h('tok-1'), pg_temp.h('claim-1'), pg_temp.h('requester-1'));
  id_c := (r ->> 'id')::uuid;
  perform public.consume_whatsapp_verification('wamid.f1', '201290000930', 'account_signup', pg_temp.h('tok-1'), now());
  r := public.start_signup_whatsapp_verification('+201290000930', 'Second', pg_temp.h('tok-2'), pg_temp.h('claim-2'), pg_temp.h('requester-2'));
  perform public.consume_whatsapp_verification('wamid.f2', '201290000930', 'account_signup', pg_temp.h('tok-2'), now());
  perform pg_temp.check(public.claim_signup_whatsapp_verification(id_c, pg_temp.h('claim-1')) ->> 'status' = 'superseded', 'earlier unused proof superseded');
  update public.whatsapp_verification_challenges set consumed_at = now() - interval '31 minutes' where id = (r ->> 'id')::uuid;
  perform pg_temp.check(public.claim_signup_whatsapp_verification((r ->> 'id')::uuid, pg_temp.h('claim-2')) ->> 'status' = 'expired', 'verification window');

  -- Per-requester hourly limit.
  for i in 1..9 loop
    update public.whatsapp_verification_challenges set created_at = created_at - interval '1 minute' where requester_hash = rq_v;
    perform pg_temp.check(public.start_signup_whatsapp_verification('+20129000094' || (i % 10), 'V', pg_temp.h('rl-' || i), pg_temp.h('rc-' || i), rq_v) ->> 'status' = 'started', 'within requester limit');
  end loop;
  update public.whatsapp_verification_challenges set created_at = created_at - interval '1 minute' where requester_hash = rq_v;
  perform pg_temp.check(public.start_signup_whatsapp_verification('+201290000949', 'V', pg_temp.h('rl-x'), pg_temp.h('rc-x'), rq_v) ->> 'status' = 'rate_limited', 'ten per hour per requester');

  -- Parent challenges.
  perform pg_temp.check(public.start_parent_whatsapp_verification(gen_random_uuid(), '+201290000911', pg_temp.h('p')) ->> 'status' = 'account_phone_unverified', 'unknown account');
  perform pg_temp.check(public.start_parent_whatsapp_verification(s1, '+201290000902', pg_temp.h('p')) ->> 'status' = 'same_phone', 'parent differs from own phone');
  perform pg_temp.check(public.start_parent_whatsapp_verification(s3, '+201290000911', pg_temp.h('p')) ->> 'status' = 'already_complete', 'completed setup');
  r := public.start_parent_whatsapp_verification(s1, '+201290000911', pg_temp.h('parent-1'));
  perform pg_temp.check(r ->> 'status' = 'started', 'parent challenge opens');
  parent_id := (r ->> 'id')::uuid;
  perform pg_temp.check(public.parent_whatsapp_verification_status(s1) ->> 'status' = 'pending', 'parent status pending');
  perform pg_temp.check(public.parent_whatsapp_verification_status(s2) ->> 'status' = 'none', 'other student sees nothing');
  perform pg_temp.check(not public.cancel_parent_whatsapp_verification(s2, parent_id), 'another student cannot cancel');

  -- Expired: sent after expiry is refused even if it arrives within the grace period.
  update public.whatsapp_verification_challenges set created_at = now() - interval '11 minutes', expires_at = now() - interval '1 minute' where id = parent_id;
  r := public.consume_whatsapp_verification('wamid.p1', '201290000911', 'parent_phone', pg_temp.h('parent-1'), now());
  perform pg_temp.check(r ->> 'outcome' = 'expired', 'expired after send');
  -- Sent before expiry, delivered late within five minutes: accepted.
  update public.whatsapp_verification_challenges set created_at = now() - interval '9 minutes', expires_at = now() + interval '1 minute' where id = parent_id;

  -- Parent message verifies only the bound student.
  r := public.consume_whatsapp_verification('wamid.p2', '201290000911', 'parent_phone', pg_temp.h('parent-1'), now());
  perform pg_temp.check(r ->> 'outcome' = 'verified' and r ->> 'userId' = s1::text, 'parent verified');
  perform pg_temp.check((select parent_phone = '+201290000911' and parent_phone_verified_at is not null and level_id is null
    from public.student_profiles where user_id = s1), 'bound student parent set');
  perform pg_temp.check(not exists (select 1 from public.student_profiles where user_id = s2), 'other student untouched');
  perform pg_temp.check(public.parent_whatsapp_verification_status(s1) ->> 'status' = 'verified', 'parent status verified');

  -- Supersession and cancellation.
  update public.whatsapp_verification_challenges set created_at = created_at - interval '1 minute' where user_id = s2;
  r := public.start_parent_whatsapp_verification(s2, '+201290000912', pg_temp.h('parent-2a'));
  update public.whatsapp_verification_challenges set created_at = created_at - interval '1 minute' where user_id = s2;
  r := public.start_parent_whatsapp_verification(s2, '+201290000912', pg_temp.h('parent-2b'));
  perform pg_temp.check(public.consume_whatsapp_verification('wamid.p3', '201290000912', 'parent_phone', pg_temp.h('parent-2a'), now()) ->> 'outcome' = 'superseded', 'older link superseded');
  perform pg_temp.check(public.cancel_parent_whatsapp_verification(s2, (r ->> 'id')::uuid), 'student cancels own link');
  perform pg_temp.check(public.consume_whatsapp_verification('wamid.p4', '201290000912', 'parent_phone', pg_temp.h('parent-2b'), now()) ->> 'outcome' = 'superseded', 'cancelled link refused');
  perform pg_temp.check(not exists (select 1 from public.student_profiles where user_id = s2), 'no parent after refusals');

  -- Hourly challenge limit.
  for i in 1..3 loop
    update public.whatsapp_verification_challenges set created_at = created_at - interval '1 minute' where user_id = s2;
    perform pg_temp.check(public.start_parent_whatsapp_verification(s2, '+201290000912', pg_temp.h('lim-' || i)) ->> 'status' = 'started', 'within limit');
  end loop;
  update public.whatsapp_verification_challenges set created_at = created_at - interval '1 minute' where user_id = s2;
  perform pg_temp.check(public.start_parent_whatsapp_verification(s2, '+201290000912', pg_temp.h('lim-x')) ->> 'status' = 'rate_limited', 'five per hour');

  -- Wrong-sender lock after five attempts.
  update public.whatsapp_verification_challenges set created_at = created_at - interval '1 hour' where user_id = s2;
  r := public.start_parent_whatsapp_verification(s2, '+201290000912', pg_temp.h('lock'));
  for i in 1..5 loop
    perform public.consume_whatsapp_verification('wamid.l' || i, '2012900008' || (10 + i), 'parent_phone', pg_temp.h('lock'), now());
  end loop;
  perform pg_temp.check(public.consume_whatsapp_verification('wamid.l9', '201290000912', 'parent_phone', pg_temp.h('lock'), now()) ->> 'outcome' = 'locked', 'locked after five mismatches');

  -- Per-sender limit on unsuccessful messages.
  for i in 1..10 loop
    perform public.consume_whatsapp_verification('wamid.r' || i, '201290000877', 'parent_phone', pg_temp.h('guess-' || i), now());
  end loop;
  perform pg_temp.check(public.consume_whatsapp_verification('wamid.r11', '201290000877', 'parent_phone', pg_temp.h('guess-x'), now()) ->> 'outcome' = 'rate_limited', 'sender rate limited');

  -- Input validation.
  perform pg_temp.check(public.consume_whatsapp_verification('wamid.v', '+201290000911', 'parent_phone', pg_temp.h('x'), now()) ->> 'outcome' = 'invalid', 'sender digits only');
  perform pg_temp.check(public.consume_whatsapp_verification('wamid.v', '201290000911', 'other', pg_temp.h('x'), now()) ->> 'outcome' = 'invalid', 'purpose checked');
end $$;

rollback;
