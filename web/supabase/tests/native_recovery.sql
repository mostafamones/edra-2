-- Native password recovery ledger: service-only tables and functions; verification limits per phone
-- and per requester with retry delays; ticket issue bounds, supersession of unclaimed older tickets,
-- exclusive claims, release only by the claim holder, spending, expiry and account deletion. The
-- concurrent claim race is in concurrency.sh. Only the disposable GitHub Actions database.
begin;

create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Native recovery check failed: %', label; end if; end $$;
create function pg_temp.h(value text) returns text language sql as $$ select encode(sha256(convert_to(value, 'utf8')), 'hex') $$;

do $$ begin
  perform pg_temp.check(not has_table_privilege('authenticated', 'public.auth_recovery_tickets', 'select')
    and not has_table_privilege('anon', 'public.auth_recovery_tickets', 'select')
    and not has_table_privilege('authenticated', 'public.auth_recovery_attempts', 'insert')
    and not has_table_privilege('anon', 'public.auth_recovery_attempts', 'select'), 'tables are service-only');
  perform pg_temp.check(not has_function_privilege('anon', 'public.begin_recovery_verification(text,text)', 'execute')
    and not has_function_privilege('authenticated', 'public.begin_recovery_verification(text,text)', 'execute')
    and not has_function_privilege('anon', 'public.issue_recovery_ticket(uuid,uuid,timestamptz)', 'execute')
    and not has_function_privilege('authenticated', 'public.claim_recovery_ticket(uuid,uuid)', 'execute')
    and not has_function_privilege('anon', 'public.claim_recovery_ticket(uuid,uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.release_recovery_ticket(uuid,uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.spend_recovery_ticket(uuid,uuid)', 'execute')
    and has_function_privilege('service_role', 'public.begin_recovery_verification(text,text)', 'execute')
    and has_function_privilege('service_role', 'public.issue_recovery_ticket(uuid,uuid,timestamptz)', 'execute')
    and has_function_privilege('service_role', 'public.claim_recovery_ticket(uuid,uuid)', 'execute')
    and has_function_privilege('service_role', 'public.release_recovery_ticket(uuid,uuid)', 'execute')
    and has_function_privilege('service_role', 'public.spend_recovery_ticket(uuid,uuid)', 'execute'), 'function grants');
end $$;

insert into auth.users (id, phone, phone_confirmed_at) values
  ('7dec0000-0000-4000-8000-000000000001', '201290000951', now()),
  ('7dec0000-0000-4000-8000-000000000002', '201290000952', now());

do $$
declare
  u1 constant uuid := '7dec0000-0000-4000-8000-000000000001';
  u2 constant uuid := '7dec0000-0000-4000-8000-000000000002';
  t1 constant uuid := '7dec0000-0000-4000-8000-0000000000a1';
  t2 constant uuid := '7dec0000-0000-4000-8000-0000000000a2';
  t3 constant uuid := '7dec0000-0000-4000-8000-0000000000a3';
  t4 constant uuid := '7dec0000-0000-4000-8000-0000000000a4';
  c1 constant uuid := '7dec0000-0000-4000-8000-0000000000c1';
  c2 constant uuid := '7dec0000-0000-4000-8000-0000000000c2';
  r jsonb;
begin
  -- Input validation.
  perform pg_temp.check(public.begin_recovery_verification('x', pg_temp.h('p')) ->> 'status' = 'invalid', 'requester hash shape');
  perform pg_temp.check(public.begin_recovery_verification(pg_temp.h('r'), null) ->> 'status' = 'invalid', 'phone hash shape');

  -- Per phone: five attempts per 15 minutes across requesters, then a retry delay.
  for i in 1..5 loop
    perform pg_temp.check(public.begin_recovery_verification(pg_temp.h('rq-' || i), pg_temp.h('phone-a')) ->> 'status' = 'allowed', 'phone attempt ' || i);
  end loop;
  r := public.begin_recovery_verification(pg_temp.h('rq-6'), pg_temp.h('phone-a'));
  perform pg_temp.check(r ->> 'status' = 'throttled' and (r ->> 'retryAfter')::integer between 1 and 900, 'phone limited with retry');
  perform pg_temp.check((select count(*) from public.auth_recovery_attempts where phone_hash = pg_temp.h('phone-a')) = 5, 'refused attempts are not recorded');
  update public.auth_recovery_attempts set created_at = created_at - interval '16 minutes' where phone_hash = pg_temp.h('phone-a');
  perform pg_temp.check(public.begin_recovery_verification(pg_temp.h('rq-6'), pg_temp.h('phone-a')) ->> 'status' = 'allowed', 'phone window slides');

  -- Per requester: twenty attempts per 15 minutes across phones.
  for i in 1..20 loop
    perform pg_temp.check(public.begin_recovery_verification(pg_temp.h('rq-b'), pg_temp.h('phone-b' || i)) ->> 'status' = 'allowed', 'requester attempt ' || i);
  end loop;
  perform pg_temp.check(public.begin_recovery_verification(pg_temp.h('rq-b'), pg_temp.h('phone-b-new')) ->> 'status' = 'throttled', 'requester limited');
  perform pg_temp.check(public.begin_recovery_verification(pg_temp.h('rq-c'), pg_temp.h('phone-b-new')) ->> 'status' = 'allowed', 'other requester unaffected');

  -- Issue bounds.
  perform pg_temp.check(not public.issue_recovery_ticket(t1, u1, now() - interval '1 second'), 'past expiry refused');
  perform pg_temp.check(not public.issue_recovery_ticket(t1, u1, now() + interval '20 minutes'), 'over-long expiry refused');
  perform pg_temp.check(not public.issue_recovery_ticket(null, u1, now() + interval '10 minutes'), 'id required');
  perform pg_temp.check(public.issue_recovery_ticket(t1, u1, now() + interval '10 minutes'), 'ticket issued');

  -- Exclusive claim; release only by the holder; a released ticket is claimable again.
  perform pg_temp.check(public.claim_recovery_ticket(t1, c1), 'first claim');
  perform pg_temp.check(not public.claim_recovery_ticket(t1, c2), 'second claim refused while held');
  perform pg_temp.check(not public.release_recovery_ticket(t1, c2), 'non-holder cannot release');
  perform pg_temp.check(public.release_recovery_ticket(t1, c1), 'holder releases after a rejected password');
  perform pg_temp.check(public.claim_recovery_ticket(t1, c2), 'reclaimed after release');

  -- Spent tickets never return; an unreleased claim is already final.
  perform pg_temp.check(public.spend_recovery_ticket(t1, c2), 'spent by holder');
  perform pg_temp.check(not public.release_recovery_ticket(t1, c2), 'spent ticket cannot be released');
  perform pg_temp.check(not public.claim_recovery_ticket(t1, c1), 'spent ticket cannot be claimed');
  perform pg_temp.check(not public.claim_recovery_ticket(t4, c1), 'unknown ticket cannot be claimed');

  -- A newer ticket supersedes unclaimed older ones of the same account, not other accounts'.
  perform pg_temp.check(public.issue_recovery_ticket(t2, u1, now() + interval '10 minutes'), 'second ticket');
  perform pg_temp.check(public.issue_recovery_ticket(t4, u2, now() + interval '10 minutes'), 'other account ticket');
  perform pg_temp.check(public.issue_recovery_ticket(t3, u1, now() + interval '10 minutes'), 'third ticket');
  perform pg_temp.check(not public.claim_recovery_ticket(t2, c1), 'superseded ticket refused');
  perform pg_temp.check(public.claim_recovery_ticket(t4, c1), 'other account unaffected');

  -- Expired tickets are not claimable.
  update public.auth_recovery_tickets set created_at = now() - interval '11 minutes', expires_at = now() - interval '1 minute' where id = t3;
  perform pg_temp.check(not public.claim_recovery_ticket(t3, c2), 'expired ticket refused');

  -- Account deletion removes its tickets.
  delete from auth.users where id = u2;
  perform pg_temp.check(not exists (select 1 from public.auth_recovery_tickets where id = t4), 'tickets follow the account');

  -- Window constraint.
  begin
    insert into public.auth_recovery_tickets (id, user_id, expires_at) values (gen_random_uuid(), u1, now() + interval '1 hour');
    raise exception 'Native recovery check failed: window constraint';
  exception when check_violation then null;
  end;
end $$;

rollback;
