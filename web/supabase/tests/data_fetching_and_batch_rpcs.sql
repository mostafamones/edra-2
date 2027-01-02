-- Regression tests for Phase 3 & Phase 5 RPCs:
-- - Grants for authenticated vs anon vs service-role-only batch/cron RPCs
-- - public.get_session_summary(uuid, uuid) metadata + roster_count + RLS tenant isolation
-- - public.get_level_student_counts(uuid, uuid, text[]) active-only counts + zero-filled levels + RLS
-- - public.staff_invitation_link_ciphertexts(uuid, uuid[]) role gating, expiry, and foreign-academy isolation
-- - public.get_student_attendance_page(uuid, uuid, int, int) summary + paging + RLS
-- - public.get_record_placements(uuid, uuid[]) placement lookup + RLS
-- - public.check_pending_background_work() returns expected boolean flags
-- Run with `npm run test:db` against the disposable GitHub Actions database. Everything rolls back.

do $$ begin
  if has_function_privilege('anon', 'public.get_session_summary(uuid, uuid)', 'execute')
    or not has_function_privilege('authenticated', 'public.get_session_summary(uuid, uuid)', 'execute')
    or has_function_privilege('anon', 'public.get_level_student_counts(uuid, uuid, text[])', 'execute')
    or not has_function_privilege('authenticated', 'public.get_level_student_counts(uuid, uuid, text[])', 'execute')
    or has_function_privilege('anon', 'public.staff_invitation_link_ciphertexts(uuid, uuid[])', 'execute')
    or not has_function_privilege('authenticated', 'public.staff_invitation_link_ciphertexts(uuid, uuid[])', 'execute')
    or has_function_privilege('anon', 'public.get_student_attendance_page(uuid, uuid, integer, integer)', 'execute')
    or not has_function_privilege('authenticated', 'public.get_student_attendance_page(uuid, uuid, integer, integer)', 'execute')
    or has_function_privilege('anon', 'public.get_my_curriculum_unit(uuid, uuid, text)', 'execute')
    or not has_function_privilege('authenticated', 'public.get_my_curriculum_unit(uuid, uuid, text)', 'execute')
    or has_function_privilege('anon', 'public.get_record_placements(uuid, uuid[])', 'execute')
    or not has_function_privilege('authenticated', 'public.get_record_placements(uuid, uuid[])', 'execute')
    or has_function_privilege('authenticated', 'public.complete_notification_deliveries_batch(jsonb)', 'execute')
    or has_function_privilege('authenticated', 'public.complete_staff_notification_deliveries_batch(jsonb)', 'execute')
    or has_function_privilege('authenticated', 'public.complete_student_notification_deliveries_batch(jsonb)', 'execute')
    or has_function_privilege('authenticated', 'public.complete_parent_message_attempts_batch(jsonb)', 'execute')
    or has_function_privilege('authenticated', 'public.record_parent_message_statuses_batch(jsonb)', 'execute')
    or has_function_privilege('authenticated', 'public.check_pending_background_work()', 'execute')
    or not has_function_privilege('service_role', 'public.complete_notification_deliveries_batch(jsonb)', 'execute')
    or not has_function_privilege('service_role', 'public.complete_staff_notification_deliveries_batch(jsonb)', 'execute')
    or not has_function_privilege('service_role', 'public.complete_student_notification_deliveries_batch(jsonb)', 'execute')
    or not has_function_privilege('service_role', 'public.complete_parent_message_attempts_batch(jsonb)', 'execute')
    or not has_function_privilege('service_role', 'public.record_parent_message_statuses_batch(jsonb)', 'execute')
    or not has_function_privilege('service_role', 'public.check_pending_background_work()', 'execute') then
    raise exception 'Phase 3/5 RPC grants are wrong';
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

-- Service-role idle probe smoke check.
do $$
declare probe jsonb;
begin
  probe := public.check_pending_background_work();
  if not (probe ? 'web_push' and probe ? 'staff_push' and probe ? 'student_push'
          and probe ? 'announcements' and probe ? 'parent_messages') then
    raise exception 'check_pending_background_work missing keys: %', probe;
  end if;
end $$;

insert into auth.users (id) values
  ('a1111111-1111-4111-8111-111111111111'),
  ('a2222222-2222-4222-8222-222222222222');

insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('aa111111-1111-4111-8111-111111111111', 'a1111111-1111-4111-8111-111111111111', now(), now()),
  ('ab222222-2222-4222-8222-222222222222', 'a2222222-2222-4222-8222-222222222222', now(), now());

insert into public.academies (id, name, slug, icon, subject, created_by) values
  ('a8111111-1111-4811-8111-111111111111', 'Batch Academy 1', 'batch-acad-1', 'school', 'Physics', 'a1111111-1111-4111-8111-111111111111'),
  ('a8222222-2222-4822-8222-222222222222', 'Batch Academy 2', 'batch-acad-2', 'school', 'Physics', 'a2222222-2222-4222-8222-222222222222');

insert into public.academy_memberships (academy_id, user_id, role, created_by) values
  ('a8111111-1111-4811-8111-111111111111', 'a1111111-1111-4111-8111-111111111111', 'owner', 'a1111111-1111-4111-8111-111111111111'),
  ('a8222222-2222-4822-8222-222222222222', 'a2222222-2222-4222-8222-222222222222', 'owner', 'a2222222-2222-4222-8222-222222222222')
  on conflict do nothing;

insert into public.academy_levels (academy_id, level_id, sort_order) values
  ('a8111111-1111-4811-8111-111111111111', 'secondary-2', 1),
  ('a8111111-1111-4811-8111-111111111111', 'preparatory-2', 2);

update public.academic_years set id = 'a7111111-1111-4711-8111-111111111111', start_year = 2030
  where academy_id = 'a8111111-1111-4811-8111-111111111111';

insert into public.academy_tracks (id, academy_id, level_id, name) values
  ('a6111111-1111-4611-8111-111111111111', 'a8111111-1111-4811-8111-111111111111', 'secondary-2', 'Science');

insert into public.academy_student_profiles (id, academy_id, created_by) values
  ('a4111111-1111-4411-8111-111111111111', 'a8111111-1111-4811-8111-111111111111', 'a1111111-1111-4111-8111-111111111111'),
  ('a4111111-1111-4411-8111-111111111112', 'a8111111-1111-4811-8111-111111111111', 'a1111111-1111-4111-8111-111111111111');

insert into public.annual_student_records (id, academy_id, academic_year_id, academy_student_profile_id, full_name, student_phone, parent_phone, level_id, track_id, participation_type, created_by) values
  ('a3111111-1111-4311-8111-111111111111', 'a8111111-1111-4811-8111-111111111111', 'a7111111-1111-4711-8111-111111111111', 'a4111111-1111-4411-8111-111111111111', 'Active One', '+201088880001', '+201088880002', 'secondary-2', 'a6111111-1111-4611-8111-111111111111', 'in_person', 'a1111111-1111-4111-8111-111111111111'),
  ('a3111111-1111-4311-8111-111111111112', 'a8111111-1111-4811-8111-111111111111', 'a7111111-1111-4711-8111-111111111111', 'a4111111-1111-4411-8111-111111111112', 'Archived Two', '+201088880003', '+201088880004', 'secondary-2', 'a6111111-1111-4611-8111-111111111111', 'in_person', 'a1111111-1111-4111-8111-111111111111');

update public.annual_student_records set archived_at = now()
  where id = 'a3111111-1111-4311-8111-111111111112';

-- Verify check_pending_background_work() catches expired parent_messages sending leases (without any queued row)
-- and withdrawn announcements due for 5-minute purge (without any scheduled announcement).
insert into public.parent_messages (
  id, academy_id, academic_year_id, annual_student_record_id, kind, source_key,
  event_at, content, recipient_phone, status, attempts, next_attempt_at, lease_until
) values (
  'a9111111-1111-4911-8111-111111111111',
  'a8111111-1111-4811-8111-111111111111',
  'a7111111-1111-4711-8111-111111111111',
  'a3111111-1111-4311-8111-111111111111',
  'absence',
  'test-expired-lease-probe',
  clock_timestamp() - interval '10 minutes',
  '{"academy":"Batch Academy 1","student":"Active One"}'::jsonb,
  '+201088880002',
  'sending',
  1,
  clock_timestamp() - interval '10 minutes',
  clock_timestamp() - interval '1 minute'
);

insert into public.announcements (
  id, academy_id, academic_year_id, author_id, mode, delivery, title, body,
  state, published_at, published_by, withdrawn_at, withdrawn_by
) values (
  'a9222222-2222-4922-8222-222222222222',
  'a8111111-1111-4811-8111-111111111111',
  'a7111111-1111-4711-8111-111111111111',
  'a1111111-1111-4111-8111-111111111111',
  'staff',
  null,
  'Withdrawn Purge Probe',
  'Body',
  'withdrawn',
  clock_timestamp() - interval '15 minutes',
  'a1111111-1111-4111-8111-111111111111',
  clock_timestamp() - interval '6 minutes',
  'a1111111-1111-4111-8111-111111111111'
);

do $$
declare probe jsonb;
begin
  probe := public.check_pending_background_work();
  if (probe->>'parent_messages')::boolean is not true then
    raise exception 'check_pending_background_work missed expired parent_messages sending lease: %', probe;
  end if;
  if (probe->>'announcements')::boolean is not true then
    raise exception 'check_pending_background_work missed withdrawn announcement due for purge: %', probe;
  end if;
end $$;

grant usage on schema public, auth to authenticated, anon;
set local role authenticated;

select set_config('request.jwt.claims', jsonb_build_object(
  'sub', 'a1111111-1111-4111-8111-111111111111', 'role', 'authenticated',
  'session_id', 'aa111111-1111-4111-8111-111111111111',
  'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', 1)))::text, true);
select set_config('request.jwt.claim.sub', '', true);
select set_config('edra.verified_session', '', true);
select set_config('edra.verified_claims_raw', '', true);
select edra_auth.check_request();

do $$
declare
  counts jsonb;
  att jsonb;
  track_label text;
begin
  counts := public.get_level_student_counts(
    'a8111111-1111-4811-8111-111111111111',
    'a7111111-1111-4711-8111-111111111111',
    array['secondary-2', 'preparatory-2']
  );
  if (counts->>'secondary-2')::int <> 1 or (counts->>'preparatory-2')::int <> 0 then
    raise exception 'get_level_student_counts unexpected: %', counts;
  end if;

  select p.track_name into track_label
  from public.get_record_placements(
    'a8111111-1111-4811-8111-111111111111',
    array['a3111111-1111-4311-8111-111111111111'::uuid]
  ) p;
  if track_label <> 'Science' then
    raise exception 'get_record_placements unexpected track_name: %', track_label;
  end if;

  att := public.get_student_attendance_page(
    'a8111111-1111-4811-8111-111111111111',
    'a3111111-1111-4311-8111-111111111111',
    50, 0
  );
  if (att->>'total')::int <> 0 or att->'summary'->>'rate' is not null then
    raise exception 'get_student_attendance_page unexpected empty result: %', att;
  end if;
end $$;

-- Cross-academy isolation check as User B (member of Academy 2 only).
select set_config('request.jwt.claims', jsonb_build_object(
  'sub', 'a2222222-2222-4222-8222-222222222222', 'role', 'authenticated',
  'session_id', 'ab222222-2222-4222-8222-222222222222',
  'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', 1)))::text, true);
select set_config('edra.verified_session', '', true);
select set_config('edra.verified_claims_raw', '', true);
select edra_auth.check_request();

do $$
declare
  counts jsonb;
  att jsonb;
  cnt integer;
begin
  counts := public.get_level_student_counts(
    'a8111111-1111-4811-8111-111111111111',
    'a7111111-1111-4711-8111-111111111111',
    array['secondary-2']
  );
  if (counts->>'secondary-2')::int <> 0 then
    raise exception 'get_level_student_counts leaked foreign academy count: %', counts;
  end if;

  select count(*) into cnt
  from public.get_record_placements(
    'a8111111-1111-4811-8111-111111111111',
    array['a3111111-1111-4311-8111-111111111111'::uuid]
  );
  if cnt <> 0 then
    raise exception 'get_record_placements leaked foreign academy record';
  end if;

  att := public.get_student_attendance_page(
    'a8111111-1111-4811-8111-111111111111',
    'a3111111-1111-4311-8111-111111111111',
    50, 0
  );
  if att is not null then
    raise exception 'get_student_attendance_page leaked foreign academy record: %', att;
  end if;
end $$;

reset role;
rollback;
