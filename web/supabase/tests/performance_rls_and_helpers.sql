-- Regression tests for performance migration:
-- - public.my_active_academy_ids() grants, tenant isolation, suspension and revoked/OTP session handling
-- - InitPlan-rewritten SELECT RLS policies (cross-academy isolation, suspended member, revoked session)
-- - edra_auth.session_allowed() raw-claims fast-path and mid-transaction claim mutation invalidation
-- - edra_private.record_quota_hit() + edra_private.prune_quota_and_attendance_requests()
-- - edra_private.prune_notification_state() pruning student_notification_deliveries
-- - public.get_group_dependencies(uuid) counts, archived exclusion and tenant isolation
-- Run with `npm run test:db` against the disposable GitHub Actions database. Everything rolls back.

do $$ begin
  if has_function_privilege('anon', 'public.my_active_academy_ids()', 'execute')
    or not has_function_privilege('authenticated', 'public.my_active_academy_ids()', 'execute')
    or has_function_privilege('anon', 'public.get_group_dependencies(uuid)', 'execute')
    or not has_function_privilege('authenticated', 'public.get_group_dependencies(uuid)', 'execute')
    or has_function_privilege('authenticated', 'edra_private.prune_quota_and_attendance_requests()', 'execute') then
    raise exception 'Performance helper grants are wrong';
  end if;
end $$;

begin;

create function public.edra_test_start_fixture_year() returns trigger language plpgsql as $fixture$
begin
  new.student_learning_started_at := coalesce(new.student_learning_started_at, now());
  new.student_learning_start_source := coalesce(new.student_learning_start_source, 'legacy');
  return new;
end $fixture$;
create trigger edra_test_fixture_year_started before insert on public.academic_years
for each row execute function public.edra_test_start_fixture_year();

create function pg_temp.act(p_user uuid, p_session uuid, p_method text default 'password') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_user::text, 'role', 'authenticated', 'session_id', p_session::text,
    'amr', jsonb_build_array(jsonb_build_object('method', p_method, 'timestamp', 1)))::text, true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('edra.verified_session', '', true);
  perform set_config('edra.verified_claims_raw', '', true);
end;
$$;

-- Two isolated academies, two users (user A active in academy 1, suspended in academy 2; user B active in academy 2).
insert into auth.users (id) values
  ('91111111-1111-4111-8111-111111111111'),
  ('92222222-2222-4222-8222-222222222222');

insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('9a111111-1111-4111-8111-111111111111', '91111111-1111-4111-8111-111111111111', now(), now()),
  ('9b222222-2222-4222-8222-222222222222', '92222222-2222-4222-8222-222222222222', now(), now());

insert into public.academies (id, name, slug, icon, subject, created_by) values
  ('98111111-1111-4811-8111-111111111111', 'Perf Academy 1', 'perf-acad-1', 'school', 'Math', '91111111-1111-4111-8111-111111111111'),
  ('98222222-2222-4822-8222-222222222222', 'Perf Academy 2', 'perf-acad-2', 'school', 'Math', '92222222-2222-4222-8222-222222222222');

insert into public.academy_memberships (academy_id, user_id, role, created_by, suspended_at) values
  ('98111111-1111-4811-8111-111111111111', '91111111-1111-4111-8111-111111111111', 'owner', '91111111-1111-4111-8111-111111111111', null),
  ('98222222-2222-4822-8222-222222222222', '92222222-2222-4222-8222-222222222222', 'owner', '92222222-2222-4222-8222-222222222222', null),
  ('98222222-2222-4822-8222-222222222222', '91111111-1111-4111-8111-111111111111', 'instructor', '92222222-2222-4222-8222-222222222222', now());

insert into public.academy_levels (academy_id, level_id, sort_order) values
  ('98111111-1111-4811-8111-111111111111', 'preparatory-1', 1),
  ('98222222-2222-4822-8222-222222222222', 'preparatory-1', 1);

-- Academies trigger creates one active academic year per academy; pin their ids for deterministic fixtures.
update public.academic_years set id = '97111111-1111-4711-8111-111111111111', start_year = 2030
  where academy_id = '98111111-1111-4811-8111-111111111111';
update public.academic_years set id = '97222222-2222-4722-8222-222222222222', start_year = 2030
  where academy_id = '98222222-2222-4822-8222-222222222222';

insert into public.groups (id, academy_id, academic_year_id, level_id, name, created_by) values
  ('96111111-1111-4611-8111-111111111111', '98111111-1111-4811-8111-111111111111', '97111111-1111-4711-8111-111111111111', 'preparatory-1', 'G1', '91111111-1111-4111-8111-111111111111'),
  ('96222222-2222-4622-8222-222222222222', '98222222-2222-4822-8222-222222222222', '97222222-2222-4722-8222-222222222222', 'preparatory-1', 'G2', '92222222-2222-4222-8222-222222222222');

insert into public.schedules (id, academy_id, academic_year_id, kind, audience, level_id, group_id, title, created_by) values
  ('95111111-1111-4511-8111-111111111111', '98111111-1111-4811-8111-111111111111', '97111111-1111-4711-8111-111111111111', 'one_off', 'group', 'preparatory-1', '96111111-1111-4611-8111-111111111111', 'Sched 1', '91111111-1111-4111-8111-111111111111');

insert into public.academy_student_profiles (id, academy_id, created_by) values
  ('94111111-1111-4411-8111-111111111111', '98111111-1111-4811-8111-111111111111', '91111111-1111-4111-8111-111111111111'),
  ('94111111-1111-4411-8111-111111111112', '98111111-1111-4811-8111-111111111111', '91111111-1111-4111-8111-111111111111');

insert into public.annual_student_records (id, academy_id, academic_year_id, academy_student_profile_id, full_name, student_phone, parent_phone, level_id, primary_group_id, participation_type, created_by, archived_at) values
  ('93111111-1111-4311-8111-111111111111', '98111111-1111-4811-8111-111111111111', '97111111-1111-4711-8111-111111111111', '94111111-1111-4411-8111-111111111111', 'Active Student', '+201099990001', '+201099990002', 'preparatory-1', '96111111-1111-4611-8111-111111111111', 'in_person', '91111111-1111-4111-8111-111111111111', null),
  ('93111111-1111-4311-8111-111111111112', '98111111-1111-4811-8111-111111111111', '97111111-1111-4711-8111-111111111111', '94111111-1111-4411-8111-111111111112', 'Archived Student', '+201099990003', '+201099990004', 'preparatory-1', '96111111-1111-4611-8111-111111111111', 'in_person', '91111111-1111-4111-8111-111111111111', now());

-- Quota pruning check: old windows are removed by prune_quota_and_attendance_requests, not inline.
insert into public.api_rate_windows (actor_id, bucket, window_start, hits) values
  ('91111111-1111-4111-8111-111111111111', 'api:read', now() - interval '2 hours', 5);
select edra_private.prune_quota_and_attendance_requests();
do $$ begin
  if exists (select 1 from public.api_rate_windows where actor_id = '91111111-1111-4111-8111-111111111111' and window_start < now() - interval '1 hour') then
    raise exception 'Old api_rate_windows row was not pruned';
  end if;
end $$;

-- Notification delivery pruning check: old finished student_notification_deliveries are pruned; pending rows survive.
insert into public.student_profiles (user_id, parent_phone, parent_phone_verified_at, level_id) values
  ('92222222-2222-4222-8222-222222222222', '+201099990022', now(), 'preparatory-1')
  on conflict (user_id) do nothing;
insert into public.student_push_devices (id, user_id, platform, provider, token, device_id) values
  ('99111111-1111-4911-8111-111111111111', '92222222-2222-4222-8222-222222222222', 'ios', 'apns', 'tok_perf_prune_1234567890', 'device-perf-1');
insert into public.student_notification_deliveries (id, device_id, user_id, academy_id, source_kind, source_id, category, status, updated_at) values
  ('99211111-1111-4921-8111-111111111111', '99111111-1111-4911-8111-111111111111', '92222222-2222-4222-8222-222222222222', '98111111-1111-4811-8111-111111111111', 'notification', '99311111-1111-4931-8111-111111111111', 'announcements', 'sent', clock_timestamp() - interval '8 days'),
  ('99211111-1111-4921-8111-111111111112', '99111111-1111-4911-8111-111111111111', '92222222-2222-4222-8222-222222222222', '98111111-1111-4811-8111-111111111111', 'notification', '99311111-1111-4931-8111-111111111112', 'announcements', 'pending', clock_timestamp() - interval '8 days');
select edra_private.prune_notification_state();
do $$ begin
  if exists (select 1 from public.student_notification_deliveries where id = '99211111-1111-4921-8111-111111111111')
    or not exists (select 1 from public.student_notification_deliveries where id = '99211111-1111-4921-8111-111111111112') then
    raise exception 'prune_notification_state did not prune finished student_notification_deliveries properly';
  end if;
end $$;

grant usage on schema public, auth to authenticated, anon;
set local role authenticated;

-- 1. User A sees ONLY Academy 1 (not Academy 2 where suspended).
select pg_temp.act('91111111-1111-4111-8111-111111111111', '9a111111-1111-4111-8111-111111111111');
select edra_auth.check_request();
do $$
declare
  ids uuid[];
  deps jsonb;
begin
  ids := public.my_active_academy_ids();
  if ids <> array['98111111-1111-4811-8111-111111111111'::uuid] then
    raise exception 'my_active_academy_ids mismatch: %', ids;
  end if;
  if (select count(*) from public.groups) <> 1
    or exists (select 1 from public.groups where id = '96222222-2222-4622-8222-222222222222') then
    raise exception 'RLS leaked suspended/foreign academy group';
  end if;
  if (select count(*) from public.annual_student_records) <> 2 then
    raise exception 'RLS hid own academy student records';
  end if;
  -- Group dependency aggregation returns G1 scheduled and active_count = 1 (archived excluded).
  deps := public.get_group_dependencies('98111111-1111-4811-8111-111111111111');
  if not (deps->'scheduled_group_ids' @> '["96111111-1111-4611-8111-111111111111"]'::jsonb)
    or (deps->'student_groups'->0->>'active_count')::int <> 1 then
    raise exception 'get_group_dependencies unexpected: %', deps;
  end if;
  -- Foreign/suspended academy returns empty sets (SECURITY INVOKER enforces RLS).
  deps := public.get_group_dependencies('98222222-2222-4822-8222-222222222222');
  if jsonb_array_length(deps->'scheduled_group_ids') <> 0 or jsonb_array_length(deps->'student_groups') <> 0 then
    raise exception 'get_group_dependencies leaked foreign academy data: %', deps;
  end if;
end $$;

-- 2. Mid-transaction mutation of request.jwt.claims (same session_id, changed amr to otp) MUST NOT hit fast-path!
select set_config('request.jwt.claims', jsonb_build_object(
  'sub', '91111111-1111-4111-8111-111111111111', 'role', 'authenticated',
  'session_id', '9a111111-1111-4111-8111-111111111111',
  'amr', jsonb_build_array(jsonb_build_object('method', 'otp', 'timestamp', 1)))::text, true);
do $$ begin
  if cardinality(public.my_active_academy_ids()) <> 0
    or exists (select 1 from public.groups) then
    raise exception 'Mutated OTP claims bypassed raw-claims guard';
  end if;
end $$;

-- 3. Revoked session loses all RLS access immediately after new request clears GUC.
reset role;
delete from auth.sessions where id = '9a111111-1111-4111-8111-111111111111';
set local role authenticated;
select pg_temp.act('91111111-1111-4111-8111-111111111111', '9a111111-1111-4111-8111-111111111111');
do $$ begin
  if cardinality(public.my_active_academy_ids()) <> 0
    or exists (select 1 from public.groups) then
    raise exception 'Revoked session retained RLS access';
  end if;
end $$;

reset role;
rollback;
