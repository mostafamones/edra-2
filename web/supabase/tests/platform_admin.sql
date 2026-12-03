-- Disposable CI only: platform admin access, audit logs, presence expiry, playback hours,
-- synthetic exclusion, exam consolidation counting, and billing history/estimates.
begin;

create function pg_temp.pcheck(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Platform admin check failed: %', label; end if; end $$;

create function pg_temp.pexpect_error(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected rejection: %', expected using errcode = 'XX001';
exception when sqlstate 'XX001' then raise;
  when others then if sqlerrm not like expected then raise exception 'Expected %, got %', expected, sqlerrm; end if;
end $$;

create temporary table pa_ids(name text primary key, id uuid not null default gen_random_uuid());
insert into pa_ids(name) values
  ('access_admin'), ('dev_readonly'), ('pm_billing'), ('academy_owner'), ('multi_staff'),
  ('student_only'), ('synth_user'), ('outsider'),
  ('real_a'), ('real_b'), ('synth_acad'), ('synth_run'),
  ('group_a'), ('sched_a'), ('sess_live'), ('sess_ended'), ('sess_archived'), ('sess_synth'),
  ('exam_draft'), ('exam_open'), ('quiz_converted'), ('assign_ready'), ('assign_draft'),
  ('program_a'), ('unit_a'), ('asset_mux'), ('asset_yt_ok'), ('asset_yt_nodur'), ('item_mux'),
  ('student_profile_multi'), ('student_profile_unlinked');
grant select on pg_temp.pa_ids to authenticated;

create function pg_temp.pid(label text) returns uuid language sql as $$ select id from pg_temp.pa_ids where name = label $$;
create function pg_temp.pact(label text) returns void language plpgsql as $$
declare uid uuid := pg_temp.pid(label); sid uuid;
begin
  select s.id into sid from auth.sessions s where s.user_id = uid limit 1;
  perform set_config('request.jwt.claims',
    case when uid is null then '' else json_build_object(
      'role', 'authenticated',
      'sub', uid::text,
      'session_id', sid::text,
      'amr', json_build_array(json_build_object('method', 'password', 'timestamp', 1))
    )::text end,
    true);
end $$;

insert into auth.users(id, phone, phone_confirmed_at, raw_user_meta_data) values
  (pg_temp.pid('access_admin'), '201000000101', now(), '{"full_name":"Access Admin"}'),
  (pg_temp.pid('dev_readonly'), '201000000102', now(), '{"full_name":"Dev Readonly"}'),
  (pg_temp.pid('pm_billing'), '201000000103', now(), '{"full_name":"PM Billing"}'),
  (pg_temp.pid('academy_owner'), '201000000104', now(), '{"full_name":"Academy Owner"}'),
  (pg_temp.pid('multi_staff'), '201000000105', now(), '{"full_name":"Multi Staff"}'),
  (pg_temp.pid('student_only'), '201000000106', now(), '{"full_name":"Student Only"}'),
  (pg_temp.pid('synth_user'), '201000000107', now(), '{"full_name":"Synth User"}'),
  (pg_temp.pid('outsider'), '201000000108', now(), '{"full_name":"Outsider"}');

insert into auth.sessions(id, user_id)
select gen_random_uuid(), id from auth.users
where id in (
  pg_temp.pid('access_admin'), pg_temp.pid('dev_readonly'), pg_temp.pid('pm_billing'),
  pg_temp.pid('academy_owner'), pg_temp.pid('multi_staff'), pg_temp.pid('student_only'),
  pg_temp.pid('synth_user'), pg_temp.pid('outsider')
);

-- Real and synthetic academies (trigger creates active academic_years automatically).
insert into public.academies(id, name, slug, icon, subject, created_by) values
  (pg_temp.pid('real_a'), 'Real Academy A', 'real-a-' || pg_temp.pid('real_a'), 'school', 'Math', pg_temp.pid('academy_owner')),
  (pg_temp.pid('real_b'), 'Real Academy B', 'real-b-' || pg_temp.pid('real_b'), 'science', 'Physics', pg_temp.pid('outsider')),
  (pg_temp.pid('synth_acad'), 'Synthetic Academy', 'synth-' || pg_temp.pid('synth_acad'), 'code', 'CS', pg_temp.pid('academy_owner'));

update public.academic_years
set student_learning_started_at = now(), student_learning_start_source = 'legacy'
where academy_id in (pg_temp.pid('real_a'), pg_temp.pid('real_b'), pg_temp.pid('synth_acad'));

insert into public.academy_memberships(academy_id, user_id, role, created_by, suspended_at) values
  (pg_temp.pid('real_a'), pg_temp.pid('academy_owner'), 'owner', pg_temp.pid('academy_owner'), null),
  (pg_temp.pid('real_a'), pg_temp.pid('multi_staff'), 'admin', pg_temp.pid('academy_owner'), null),
  (pg_temp.pid('real_a'), pg_temp.pid('outsider'), 'instructor', pg_temp.pid('academy_owner'), now()),
  (pg_temp.pid('real_b'), pg_temp.pid('outsider'), 'owner', pg_temp.pid('outsider'), null),
  (pg_temp.pid('real_b'), pg_temp.pid('multi_staff'), 'instructor', pg_temp.pid('outsider'), null);

insert into edra_private.dev_developers(user_id) values (pg_temp.pid('academy_owner'));
insert into edra_private.dev_runs(id, project_ref, recipe_version, seed, reference_date, student_count, scenario_hash, developer_id, academy_id, state, ready_at)
values (pg_temp.pid('synth_run'), 'abcdefghijklmnopqrst', 'edra-dev-v7', 'seed1', current_date, 20, repeat('a', 64), pg_temp.pid('academy_owner'), pg_temp.pid('synth_acad'), 'ready', now());
insert into edra_private.dev_contacts(phone, run_id, logical_id, purpose)
values ('+201099999999', pg_temp.pid('synth_run'), 'account:student:s1', 'login');
insert into edra_private.dev_accounts(run_id, logical_id, kind, display_name, phone, user_id, credential_ciphertext, state)
values (pg_temp.pid('synth_run'), 'account:student:s1', 'student', 'Synth Student', '+201099999999', pg_temp.pid('synth_user'), 'cipher', 'loaded');

-- Bootstrap platform access registry.
insert into edra_private.platform_admins(user_id, role, can_edit_customers_billing, can_manage_access)
values (pg_temp.pid('access_admin'), 'developer', true, true);

-- Direct private table access is completely denied to authenticated/anon.
select pg_temp.pcheck(not has_table_privilege('authenticated', 'edra_private.platform_admins', 'SELECT'), 'platform_admins hidden');
select pg_temp.pcheck(not has_table_privilege('authenticated', 'edra_private.academy_customers', 'SELECT'), 'academy_customers hidden');
select pg_temp.pcheck(not has_table_privilege('authenticated', 'edra_private.academy_billing_terms', 'SELECT'), 'billing_terms hidden');
select pg_temp.pcheck(not has_table_privilege('authenticated', 'edra_private.content_playback_daily', 'SELECT'), 'playback_daily hidden');

-- 1. Access control tests.
set local role authenticated;
select pg_temp.pact(null);
select pg_temp.pcheck((public.admin_access_context()->>'authorized')::boolean = false, 'anon denied context');
select pg_temp.pexpect_error('select public.admin_overview(null, 30)', 'forbidden');
select pg_temp.pexpect_error('select public.admin_list_customers()', 'forbidden');

-- Academy Owner + Developer Mode developer ID grants NO platform permissions.
select pg_temp.pact('academy_owner');
select pg_temp.pcheck((public.admin_access_context()->>'authorized')::boolean = false, 'academy owner and dev_developer denied platform admin');
select pg_temp.pexpect_error('select public.admin_overview(null, 30)', 'forbidden');

-- Synthetic account denied even if inserted? No, grant refuses synthetic accounts!
select pg_temp.pact('access_admin');
select pg_temp.pcheck((public.admin_access_context()->>'authorized')::boolean = true, 'access_admin authorized');
select pg_temp.pexpect_error(format('select public.admin_grant_platform_access(%L, %L, true, false)', pg_temp.pid('synth_user'), 'developer'), 'not_found');

-- Grant read-only developer and billing PM.
select public.admin_grant_platform_access(pg_temp.pid('dev_readonly'), 'developer', false, false);
select public.admin_grant_platform_access(pg_temp.pid('pm_billing'), 'product_manager', true, false);

select pg_temp.pact('dev_readonly');
select pg_temp.pcheck((public.admin_access_context()->>'canEditCustomersBilling')::boolean = false, 'dev_readonly cannot edit billing');
select pg_temp.pexpect_error(format('select public.admin_update_customer(%L, %L)', pg_temp.pid('real_a'), 'active'), 'forbidden');
select pg_temp.pexpect_error(format('select public.admin_record_billing_term(%L, %L, %L, 1000, current_date)', pg_temp.pid('real_a'), 'flat_monthly', 'EGP'), 'forbidden');
select pg_temp.pexpect_error(format('select public.admin_grant_platform_access(%L, %L, false, false)', pg_temp.pid('outsider'), 'developer'), 'forbidden');

select pg_temp.pact('pm_billing');
select pg_temp.pcheck((public.admin_access_context()->>'canEditCustomersBilling')::boolean = true, 'pm_billing can edit billing');
select pg_temp.pexpect_error(format('select public.admin_grant_platform_access(%L, %L, false, false)', pg_temp.pid('outsider'), 'developer'), 'forbidden');

-- Revoke dev_readonly and verify immediate denial + audit log.
select pg_temp.pact('access_admin');
select public.admin_revoke_platform_access(pg_temp.pid('dev_readonly'));
select pg_temp.pact('dev_readonly');
select pg_temp.pcheck((public.admin_access_context()->>'authorized')::boolean = false, 'revoked admin denied immediately');
select pg_temp.pexpect_error('select public.admin_overview(null, 30)', 'forbidden');
reset role;

-- 2. Academic fixtures, converted quiz, student links, sessions, video playback, and presence.
insert into public.academy_levels(academy_id, level_id, sort_order) values
  (pg_temp.pid('real_a'), 'grade-10', 1), (pg_temp.pid('synth_acad'), 'grade-10', 1);

insert into public.academy_student_profiles(id, academy_id, created_by, user_id, linked_at) values
  (pg_temp.pid('student_profile_multi'), pg_temp.pid('real_a'), pg_temp.pid('academy_owner'), pg_temp.pid('multi_staff'), now()),
  (pg_temp.pid('student_profile_unlinked'), pg_temp.pid('real_a'), pg_temp.pid('academy_owner'), null, null);

insert into public.annual_student_records(id, academy_id, academic_year_id, academy_student_profile_id, full_name, student_phone, parent_phone, level_id, participation_type, created_by)
select gen_random_uuid(), pg_temp.pid('real_a'), y.id, pg_temp.pid('student_profile_multi'), 'Linked Student', '+201011111111', '+201022222222', 'grade-10', 'online_only', pg_temp.pid('academy_owner')
from public.academic_years y where y.academy_id = pg_temp.pid('real_a') and y.closed_at is null;

insert into public.annual_student_records(id, academy_id, academic_year_id, academy_student_profile_id, full_name, student_phone, parent_phone, level_id, participation_type, created_by)
select gen_random_uuid(), pg_temp.pid('real_a'), y.id, pg_temp.pid('student_profile_unlinked'), 'Unlinked Student', '+201011111112', '+201022222223', 'grade-10', 'in_person', pg_temp.pid('academy_owner')
from public.academic_years y where y.academy_id = pg_temp.pid('real_a') and y.closed_at is null;

-- Schedules & sessions (1 live, 1 ended, 1 archived in real_a).
insert into public.groups(id, academy_id, academic_year_id, name, level_id)
select pg_temp.pid('group_a'), pg_temp.pid('real_a'), y.id, 'Group A', 'grade-10'
from public.academic_years y where y.academy_id = pg_temp.pid('real_a');

insert into public.schedules(id, academy_id, academic_year_id, title, kind, audience, group_id, level_id, mandatory, location, starts_on, ends_on, created_by)
select pg_temp.pid('sched_a'), pg_temp.pid('real_a'), y.id, 'Main Class', 'recurring', 'group', pg_temp.pid('group_a'), null, true, 'Room 1', y.starts_on, y.ends_on, pg_temp.pid('academy_owner')
from public.academic_years y where y.academy_id = pg_temp.pid('real_a');

insert into public.sessions(id, academy_id, academic_year_id, schedule_id, state, started_at, started_by, start_key, ended_at, ended_by, end_reason, auto_end_at, schedule_title, schedule_kind, audience, group_id, level_id, mandatory, archived_at, archived_by)
select pg_temp.pid('sess_live'), pg_temp.pid('real_a'), y.id, pg_temp.pid('sched_a'), 'live', now(), pg_temp.pid('academy_owner'), gen_random_uuid(), null, null, null, now() + interval '2 hours', 'Main Class', 'recurring', 'group', pg_temp.pid('group_a'), 'grade-10', true, null, null
from public.academic_years y where y.academy_id = pg_temp.pid('real_a');

insert into public.sessions(id, academy_id, academic_year_id, schedule_id, state, started_at, started_by, start_key, ended_at, ended_by, end_reason, auto_end_at, schedule_title, schedule_kind, audience, group_id, level_id, mandatory, archived_at, archived_by)
select pg_temp.pid('sess_ended'), pg_temp.pid('real_a'), y.id, pg_temp.pid('sched_a'), 'ended', now() - interval '1 day', pg_temp.pid('academy_owner'), gen_random_uuid(), now() - interval '23 hours', pg_temp.pid('academy_owner'), 'manual', now() - interval '20 hours', 'Main Class', 'recurring', 'group', pg_temp.pid('group_a'), 'grade-10', true, null, null
from public.academic_years y where y.academy_id = pg_temp.pid('real_a');

insert into public.sessions(id, academy_id, academic_year_id, schedule_id, state, started_at, started_by, start_key, ended_at, ended_by, end_reason, auto_end_at, schedule_title, schedule_kind, audience, group_id, level_id, mandatory, archived_at, archived_by)
select pg_temp.pid('sess_archived'), pg_temp.pid('real_a'), y.id, pg_temp.pid('sched_a'), 'ended', now() - interval '2 days', pg_temp.pid('academy_owner'), gen_random_uuid(), now() - interval '47 hours', pg_temp.pid('academy_owner'), 'manual', now() - interval '44 hours', 'Main Class', 'recurring', 'group', pg_temp.pid('group_a'), 'grade-10', true, now() - interval '46 hours', pg_temp.pid('academy_owner')
from public.academic_years y where y.academy_id = pg_temp.pid('real_a');

-- Assessments: 1 draft exam, 1 published (open) converted-quiz exam, 1 draft assignment.
insert into public.exams(id, academy_id, academic_year_id, title, audience, level_id, time_limit_minutes, opens_at, closes_at, actual_closes_at, created_by, updated_by)
select pg_temp.pid('exam_draft'), pg_temp.pid('real_a'), y.id, 'Draft Exam', 'level', 'grade-10', 30, null, null, null, pg_temp.pid('academy_owner'), pg_temp.pid('academy_owner')
from public.academic_years y where y.academy_id = pg_temp.pid('real_a');

insert into public.exams(id, academy_id, academic_year_id, title, audience, level_id, time_limit_minutes, opens_at, closes_at, actual_closes_at, created_by, updated_by)
select pg_temp.pid('quiz_converted'), pg_temp.pid('real_a'), y.id, 'Converted Quiz Exam', 'level', 'grade-10', 20, now() - interval '1 hour', now() + interval '1 hour', now() + interval '1 hour 2 minutes', pg_temp.pid('academy_owner'), pg_temp.pid('academy_owner')
from public.academic_years y where y.academy_id = pg_temp.pid('real_a');

insert into public.exam_parts(id, academy_id, exam_id, position, title, kind)
values (gen_random_uuid(), pg_temp.pid('real_a'), pg_temp.pid('quiz_converted'), 1, 'Part 1', 'written_work');
insert into public.exam_questions(id, academy_id, exam_id, part_id, position, prompt, max_score)
select gen_random_uuid(), pg_temp.pid('real_a'), pg_temp.pid('quiz_converted'), id, 1, 'Q1', 10
from public.exam_parts where exam_id = pg_temp.pid('quiz_converted');

insert into public.assignments(id, academy_id, academic_year_id, title, mode, audience, level_id, created_by, updated_by)
select pg_temp.pid('assign_draft'), pg_temp.pid('real_a'), y.id, 'Incomplete Assignment', 'paper', 'level', 'grade-10', pg_temp.pid('academy_owner'), pg_temp.pid('academy_owner')
from public.academic_years y where y.academy_id = pg_temp.pid('real_a');

-- Video assets & playback retry-safety.
insert into public.content_programs(id, academy_id, academic_year_id, level_id)
select pg_temp.pid('program_a'), pg_temp.pid('real_a'), y.id, 'grade-10' from public.academic_years y where y.academy_id = pg_temp.pid('real_a');
insert into public.content_units(id, academy_id, program_id, created_by, state, published_revision, published_version, draft)
values (pg_temp.pid('unit_a'), pg_temp.pid('real_a'), pg_temp.pid('program_a'), pg_temp.pid('academy_owner'), 'published', 1, 1,
  jsonb_build_object('title', 'Unit A', 'description', '', 'accessDays', 30, 'items', jsonb_build_array(
    jsonb_build_object('id', pg_temp.pid('item_mux'), 'kind', 'explanation', 'title', 'Mux Video', 'assetId', pg_temp.pid('asset_mux'))
  )));
insert into public.content_revisions(unit_id, academy_id, revision, document, published_by)
select id, academy_id, 1, draft, created_by from public.content_units where id = pg_temp.pid('unit_a');
insert into public.content_assets(id, academy_id, unit_id, created_by, kind, name, mime_type, status, playback_id, duration_seconds)
values
  (pg_temp.pid('asset_mux'), pg_temp.pid('real_a'), pg_temp.pid('unit_a'), pg_temp.pid('academy_owner'), 'video', 'Mux Video', 'video/mp4', 'ready', 'pb-123', 120),
  (pg_temp.pid('asset_yt_nodur'), pg_temp.pid('real_a'), pg_temp.pid('unit_a'), pg_temp.pid('academy_owner'), 'video', 'YT NoDur', 'video/youtube', 'ready', null, null);
update public.content_assets set youtube_id = 'dQw4w9WgXcQ' where id = pg_temp.pid('asset_yt_nodur');

insert into public.content_access_accounts(academy_id, academic_year_id, annual_record_id, unit_id)
select pg_temp.pid('real_a'), r.academic_year_id, r.id, pg_temp.pid('unit_a')
from public.annual_student_records r where r.academy_student_profile_id = pg_temp.pid('student_profile_multi');
insert into public.content_access_grants(id, academy_id, academic_year_id, annual_record_id, unit_id, kind, actor_id, issued_at, starts_at, expires_at, duration_seconds)
select gen_random_uuid(), pg_temp.pid('real_a'), r.academic_year_id, r.id, pg_temp.pid('unit_a'), 'staff', pg_temp.pid('academy_owner'), now(), now(), now() + interval '10 days', 864000
from public.annual_student_records r where r.academy_student_profile_id = pg_temp.pid('student_profile_multi');
update public.content_access_accounts a set current_grant_id = g.id
from public.content_access_grants g where g.unit_id = a.unit_id and g.annual_record_id = a.annual_record_id;

set local role authenticated;
select pg_temp.pact('multi_staff');
do $$
declare sid uuid;
begin
  -- Presence heartbeats for both staff and student surfaces deduplicate globally and per academy.
  perform public.record_web_presence('staff', pg_temp.pid('real_a'));
  perform public.record_web_presence('student', pg_temp.pid('real_a'));

  -- Retry-safe playback hours measurement.
  sid := (public.start_my_content_progress(pg_temp.pid('real_a'), pg_temp.pid('unit_a'), pg_temp.pid('item_mux'))->>'sessionId')::uuid;
  perform public.save_my_content_progress(pg_temp.pid('real_a'), pg_temp.pid('unit_a'), sid, 1, 10, '[[0,10]]', 18.0);
  -- Duplicate sequence 1 ignored:
  perform public.save_my_content_progress(pg_temp.pid('real_a'), pg_temp.pid('unit_a'), sid, 1, 10, '[[0,10]]', 18.0);
  -- Uncertain retry incrementing sequence to 2 with same cumulative 18.0 adds 0 delta:
  perform public.save_my_content_progress(pg_temp.pid('real_a'), pg_temp.pid('unit_a'), sid, 2, 10, '[[0,10]]', 18.0);
  -- Replay of [0,10] increases cumulative played_seconds to 27.0 (+9.0s delta):
  perform public.save_my_content_progress(pg_temp.pid('real_a'), pg_temp.pid('unit_a'), sid, 3, 10, '[[0,10]]', 27.0);
end $$;

-- Non-member cannot spoof presence for real_a.
select pg_temp.pact('student_only');
select pg_temp.pexpect_error(format('select public.record_web_presence(%L, %L)', 'staff', pg_temp.pid('real_a')), 'forbidden');

-- Synthetic account presence is ignored.
select pg_temp.pact('synth_user');
select pg_temp.pcheck((public.record_web_presence('student', null)->>'recorded')::boolean = false, 'synthetic presence ignored');

-- Verify overview metrics as access_admin.
select pg_temp.pact('access_admin');
do $$
declare
  ov_all jsonb := public.admin_overview(null, 30);
  ov_a jsonb := public.admin_overview(pg_temp.pid('real_a'), 30);
  live jsonb := public.admin_live_users(null);
begin
  perform pg_temp.pcheck((live->>'total')::int = 1 and (live->>'staff')::int = 1 and (live->>'student')::int = 1, 'live users deduplicated across surfaces');
  perform pg_temp.pcheck((ov_all#>>'{academies,currentTotal}')::int = 2, 'synthetic academy excluded');
  perform pg_temp.pcheck((ov_all#>>'{staff,currentTotal}')::int = 3, 'staff deduplicated globally (academy_owner, multi_staff, outsider)');
  perform pg_temp.pcheck((ov_a#>>'{accounts,currentTotal}')::int = 2 and (ov_a#>>'{accounts,studentLinks}')::int = 1 and (ov_a#>>'{accounts,staffAccounts}')::int = 2, 'academy accounts combine and deduplicate student links + staff');
  perform pg_temp.pcheck((ov_a#>>'{studentRecords,currentTotal}')::int = 2, 'student records include unlinked active records');
  perform pg_temp.pcheck((ov_a#>>'{sessions,periodTotal}')::int = 2 and (ov_a#>>'{sessions,live}')::int = 1 and (ov_a#>>'{sessions,ended}')::int = 1, 'sessions exclude archived and split live/ended');
  perform pg_temp.pcheck((ov_a#>>'{assessments,exams,total}')::int = 2 and (ov_a#>>'{assessments,exams,draft}')::int = 1 and (ov_a#>>'{assessments,exams,published}')::int = 1, 'exams count draft and published once');
  perform pg_temp.pcheck((ov_a#>>'{assessments,assignments,total}')::int = 1 and (ov_a#>>'{assessments,assignments,draft}')::int = 1, 'assignments count incomplete draft');
  perform pg_temp.pcheck((ov_a#>>'{hoursWatched,coverage,trackedMuxAssets}')::int = 1 and (ov_a#>>'{hoursWatched,coverage,untrackedYoutubeAssets}')::int = 1, 'video coverage counts tracked mux vs untracked youtube');
  perform pg_temp.pcheck(ov_a::text not like '%+201011111111%' and ov_a::text not like '%+201022222222%', 'overview omits student contacts');
end $$;

reset role;
-- Verify playback daily aggregation is exact 27.0s (not 45.0s or 63.0s) and presence expiry works.
select pg_temp.pcheck((select played_seconds from edra_private.content_playback_daily where academy_id = pg_temp.pid('real_a')) = 27.00, 'retry-safe playback daily sum equals 27.00s');
update edra_private.web_presence set last_seen_at = now() - interval '3 minutes';

set local role authenticated;
select pg_temp.pact('access_admin');
select pg_temp.pcheck((public.admin_live_users(null)->>'total')::int = 0, 'idle users expire after 2 minutes');

-- 3. Customer & billing workflow, historical estimates, missing quantity alert, currency grouping.
select pg_temp.pact('pm_billing');
select public.admin_update_customer(pg_temp.pid('real_a'), 'active', 'Hany Owner', '+201000000999', 'hany@academy.test', now() - interval '1 hour', 'Check onboarding');
select public.admin_add_customer_note(pg_temp.pid('real_a'), 'note', 'Initial commercial review');
-- Historical flat plan 30 days ago, new per-student plan today without confirmed quantity yet.
select public.admin_record_billing_term(pg_temp.pid('real_a'), 'flat_monthly', 'EGP', 500000, (now() at time zone 'Africa/Cairo')::date - 30, 'Launch flat plan');
select public.admin_record_billing_term(pg_temp.pid('real_a'), 'per_student_monthly', 'EGP', 2500, (now() at time zone 'Africa/Cairo')::date, 'Per student migration');
select public.admin_record_billing_term(pg_temp.pid('real_b'), 'flat_monthly', 'USD', 15000, (now() at time zone 'Africa/Cairo')::date, 'USD flat plan');

select pg_temp.pcheck((public.admin_get_customer(pg_temp.pid('real_a'))#>>'{currentEstimate,status}') = 'unavailable', 'per-student without quantity is unavailable');
select pg_temp.pcheck((public.admin_get_customer(pg_temp.pid('real_a'))#>>'{currentEstimate,reason}') = 'missing_confirmed_quantity', 'reason is missing_confirmed_quantity');
select pg_temp.pcheck((public.admin_get_customer(pg_temp.pid('real_a'), (now() at time zone 'Africa/Cairo')::date - 15)#>>'{historicalEstimate,monthlyMinor}')::bigint = 500000, 'historical estimate preserves prior flat plan');
select pg_temp.pcheck((select count(*) from jsonb_array_elements(public.admin_overview(null, 30)->'attention') x where x->>'kind' = 'missing_billing_quantity') = 1, 'missing quantity surfaces in overview attention');

-- Confirm quantity and verify estimate & currency grouping.
select public.admin_confirm_billing_quantity(pg_temp.pid('real_a'), 120, (now() at time zone 'Africa/Cairo')::date, 'Confirmed count');
select pg_temp.pcheck((public.admin_get_customer(pg_temp.pid('real_a'))#>>'{currentEstimate,monthlyMinor}')::bigint = 300000, 'per-student estimate = 2500 * 120');
select pg_temp.pcheck(jsonb_array_length(public.admin_list_customers()->'currencyTotals') = 2, 'currency totals grouped separately for EGP and USD');
select pg_temp.pcheck((select (x->>'billedStudentCount')::int from jsonb_array_elements(public.admin_list_customers()->'currencyTotals') x where x->>'currency' = 'EGP') = 120, 'billed students sum confirmed per-student quantity');
select pg_temp.pcheck((select (x->>'billedStudentMonthlyMinor')::bigint from jsonb_array_elements(public.admin_list_customers()->'currencyTotals') x where x->>'currency' = 'EGP') = 300000, 'billed student revenue sums per-student estimates');
select pg_temp.pcheck((select (x->>'billedStudentCount')::int from jsonb_array_elements(public.admin_list_customers()->'currencyTotals') x where x->>'currency' = 'USD') = 0, 'flat plans bill no students');
select pg_temp.pcheck(jsonb_array_length(public.admin_get_customer(pg_temp.pid('real_a'))->'history') >= 4, 'dated commercial history recorded');

-- Combined terms retain the earlier flat plan and leave one-time charges out of monthly estimates.
select public.admin_record_billing_term(
  pg_temp.pid('real_a'), 'combined_monthly', 'EGP', 500000,
  (now() at time zone 'Africa/Cairo')::date, null, 2500,
  '[{"label":"Support","amountMinor":10000}]'::jsonb
);
select public.admin_record_billing_charge(
  pg_temp.pid('real_a'), 'order', 'Equipment', 'USD', 20000, (now() at time zone 'Africa/Cairo')::date, pg_temp.pid('real_a')
);
select public.admin_record_billing_charge(
  pg_temp.pid('real_a'), 'order', 'Equipment', 'USD', 20000, (now() at time zone 'Africa/Cairo')::date, pg_temp.pid('real_a')
);
select pg_temp.pcheck(
  (public.admin_get_customer(pg_temp.pid('real_a'))#>>'{currentEstimate,monthlyMinor}')::bigint = 810000,
  'combined estimate adds flat fee, per-student charges and monthly extras only'
);
select pg_temp.pcheck(
  public.admin_get_customer(pg_temp.pid('real_a'))#>>'{charges,0,kind}' = 'order'
    and jsonb_array_length(public.admin_get_customer(pg_temp.pid('real_a'))->'charges') = 1,
  'order is recorded as a separate charge'
);
select pg_temp.pcheck(
  (public.admin_list_customers(p_plan => 'combined_monthly')->>'total')::int = 1,
  'combined plan is filterable'
);
select pg_temp.pact('academy_owner');
select pg_temp.pexpect_error(
  format('select public.admin_record_billing_charge(%L, %L, %L, %L, 100, current_date, gen_random_uuid())',
    pg_temp.pid('real_a'), 'fee', 'Unpermitted charge', 'EGP'), 'forbidden'
);
-- Signed-in accounts can report, but only platform admins can read.
select pg_temp.pcheck(not has_function_privilege('anon', 'public.record_alert_report(uuid,text,text)', 'EXECUTE'), 'anonymous reports blocked');
select pg_temp.pcheck(not has_table_privilege('authenticated', 'edra_private.alert_reports', 'SELECT'), 'report rows are private');
select pg_temp.pact('academy_owner');
select public.record_alert_report(pg_temp.pid('real_a'), '/app/$academySlug/students', 'students/list');
select public.record_alert_report(pg_temp.pid('real_a'), '/app/$academySlug/students', 'students/list');
select pg_temp.pexpect_error('select * from public.admin_alert_reports(25, 0)', 'forbidden');
select pg_temp.pexpect_error(
  $$select public.record_alert_report(gen_random_uuid(), '/app/students?search=private', 'students/list')$$,
  '%alert_reports_route_check%'
);
select pg_temp.pact('student_only');
select public.record_alert_report(pg_temp.pid('real_b'), '/student/$academySlug/units', 'learning/units');
select pg_temp.pexpect_error('select * from public.admin_alert_reports(25, 0)', 'forbidden');
select pg_temp.pact('pm_billing');
select pg_temp.pcheck((select count(*) from public.admin_alert_reports(25, 0)) = 2, 'platform admin can read both reports without retry duplicates');
select pg_temp.pcheck((select count(*) from public.admin_alert_reports(1, 1)) = 1, 'admin reports support pagination');
select pg_temp.pact('academy_owner');
select public.record_alert_report(gen_random_uuid(), '/app/$academySlug/students', 'students/list')
from generate_series(1, 9);
select public.record_alert_report(pg_temp.pid('real_a'), '/app/$academySlug/students', 'students/list');
select pg_temp.pexpect_error(
  $$select public.record_alert_report(gen_random_uuid(), '/app/$academySlug/students', 'students/list')$$,
  'rate_limited'
);
reset role;

-- Internal Edra Team: active admins are Admin members of one hidden academy and its staff room.
insert into pg_temp.pa_ids(name, id) select 'team', id from public.academies where platform_team;
select pg_temp.pcheck((select count(*) from public.academies where platform_team) = 1, 'one platform team academy');
select pg_temp.pcheck(exists (select 1 from public.academy_memberships m where m.academy_id = pg_temp.pid('team')
  and m.user_id = pg_temp.pid('pm_billing') and m.role = 'admin' and m.suspended_at is null), 'admins join the platform team');
select pg_temp.pcheck(exists (select 1 from public.concern_participants p join public.concerns c on c.id = p.concern_id
  where c.academy_id = pg_temp.pid('team') and c.staff_room and p.user_id = pg_temp.pid('pm_billing')), 'admins join the team staff room');
update edra_private.platform_admins set revoked_at = now(), revoked_by = pg_temp.pid('access_admin')
  where user_id = pg_temp.pid('dev_readonly') and revoked_at is null;
select pg_temp.pcheck(exists (select 1 from public.academy_memberships m where m.academy_id = pg_temp.pid('team')
  and m.user_id = pg_temp.pid('dev_readonly') and m.suspended_at is not null), 'revocation suspends team membership');

set local role authenticated;
select pg_temp.pact('pm_billing');
select pg_temp.pcheck(not (public.admin_list_customers(p_limit => 100)->'items') @> jsonb_build_array(jsonb_build_object('academyId', pg_temp.pid('team'))),
  'platform team is not a customer');
select pg_temp.pexpect_error(format('select public.admin_get_customer(%L)', pg_temp.pid('team')), 'not_found');
select pg_temp.pact('academy_owner');
select pg_temp.pexpect_error(format('update public.academies set platform_team = true where id = %L', pg_temp.pid('real_a')), 'not_permitted');
reset role;
rollback;
select 'Platform admin assertions passed' as result;
