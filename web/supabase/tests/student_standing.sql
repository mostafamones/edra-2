-- Student standing badge and trend: grants, authorization, announced-only assignment/exam
-- aggregation, excused/archived exclusion, rolling window trends, and list sorting. All fixtures roll back.
begin;

create function public.edra_test_start_fixture_year() returns trigger language plpgsql as $fixture$
begin
  new.student_learning_started_at := coalesce(new.student_learning_started_at, now());
  new.student_learning_start_source := coalesce(new.student_learning_start_source, 'legacy');
  return new;
end $fixture$;
create trigger edra_test_fixture_year_started before insert on public.academic_years
for each row execute function public.edra_test_start_fixture_year();

create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Standing check failed: %', label; end if; end $$;

create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected rejection: %', expected using errcode = 'XX001';
exception when sqlstate 'XX001' then raise;
  when others then if sqlerrm not like expected then raise exception 'Expected %, got %', expected, sqlerrm; end if;
end $$;

-- Grants and single list_student_records overload.
do $$ begin
  if has_function_privilege('anon', 'public.get_student_standing(uuid,uuid)', 'execute')
    or not has_function_privilege('authenticated', 'public.get_student_standing(uuid,uuid)', 'execute')
    or has_function_privilege('authenticated', 'edra_private.student_standing(uuid,uuid,uuid)', 'execute')
    or has_function_privilege('authenticated', 'edra_private.standing_tier_info(numeric)', 'execute')
    or (select count(*) from pg_proc where proname = 'list_student_records' and pronamespace = 'public'::regnamespace) <> 1 then
    raise exception 'Standing check failed: grants';
  end if;
end $$;

create temporary table ids(name text primary key, id uuid not null default gen_random_uuid());
insert into ids(name) values ('owner'),('instructor'),('outsider'),('academy'),('other'),
  ('a1'),('a2'),('a3'),('a4'),('a5'),('a6'),('a7'),('a_excused'),('a_arch'),('e1'),('e2'),('s_up_fast'),('s_down_fast'),('s_up');
grant select on pg_temp.ids to authenticated;
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.ids where name = label $$;
create function pg_temp.act(label text) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.id(label)::text, ''), true) $$;

insert into auth.users(id) select id from ids where name in ('owner', 'instructor', 'outsider');
insert into public.academies(id, name, slug, icon, subject, created_by) values
  (pg_temp.id('academy'), 'Standing fixture', 'standing-' || pg_temp.id('academy'), 'school', 'Math', pg_temp.id('owner')),
  (pg_temp.id('other'), 'Other standing fixture', 'standing-' || pg_temp.id('other'), 'school', 'Math', pg_temp.id('outsider'));
insert into public.academy_memberships(academy_id, user_id, role, created_by) values
  (pg_temp.id('academy'), pg_temp.id('owner'), 'owner', pg_temp.id('owner')),
  (pg_temp.id('academy'), pg_temp.id('instructor'), 'instructor', pg_temp.id('owner')),
  (pg_temp.id('other'), pg_temp.id('outsider'), 'owner', pg_temp.id('outsider'));
insert into ids(name, id) select 'year', id from public.academic_years where academy_id = pg_temp.id('academy');
insert into ids(name, id) select 'other-year', id from public.academic_years where academy_id = pg_temp.id('other');
insert into public.academy_levels(academy_id, level_id, sort_order) values
  (pg_temp.id('academy'), 'preparatory-3', 9),
  (pg_temp.id('other'), 'preparatory-3', 9);

select pg_temp.act('owner');
set local role authenticated;
-- Students:
-- r_empty: no announced results -> null
-- r_single: 1 announced result (96%) -> in progress (tier is null, result_count = 1)
-- r_up: 4 results (70, 70, 70, 90) => overall 75% (B), prev 70% (C) -> B, up
-- r_up_fast: 7 results (55, 65, 75, 81, 91, 100, 100) => overall 81% (B), recent 4 avg 93% (A) -> B, up_fast
-- r_down: 4 results (90, 90, 90, 66) => overall 84% (B), prev 90% (A) -> B, down
-- r_down_fast: 4 results (96, 96, 96, 40) => overall 82% (B), prev 96% (A+) -> B, down_fast
-- r_aplus: 4 results (96, 96, 96, 96) => overall 96% (A+), steady
select set_config('test.r_empty', id::text, true) from public.create_student_record(pg_temp.id('academy'), pg_temp.id('year'), 'Empty Student', '01011110001', '01111110001', 'preparatory-3', null, null, 'in_person');
select set_config('test.r_single', id::text, true) from public.create_student_record(pg_temp.id('academy'), pg_temp.id('year'), 'Single Student', '01011110002', '01111110001', 'preparatory-3', null, null, 'online_only');
select set_config('test.r_up', id::text, true) from public.create_student_record(pg_temp.id('academy'), pg_temp.id('year'), 'Rising Student', '01011110003', '01111110001', 'preparatory-3', null, null, 'in_person');
select set_config('test.r_up_fast', id::text, true) from public.create_student_record(pg_temp.id('academy'), pg_temp.id('year'), 'Surging Student', '01011110004', '01111110001', 'preparatory-3', null, null, 'online_only');
select set_config('test.r_down', id::text, true) from public.create_student_record(pg_temp.id('academy'), pg_temp.id('year'), 'Falling Student', '01011110005', '01111110001', 'preparatory-3', null, null, 'in_person');
select set_config('test.r_down_fast', id::text, true) from public.create_student_record(pg_temp.id('academy'), pg_temp.id('year'), 'Dropping Fast Student', '01011110006', '01111110001', 'preparatory-3', null, null, 'in_person');
select set_config('test.r_aplus', id::text, true) from public.create_student_record(pg_temp.id('academy'), pg_temp.id('year'), 'Top Student', '01011110007', '01111110001', 'preparatory-3', null, null, 'in_person');
reset role;

insert into ids(name, id) values
  ('r_empty', current_setting('test.r_empty')::uuid),
  ('r_single', current_setting('test.r_single')::uuid),
  ('r_up', current_setting('test.r_up')::uuid),
  ('r_up_fast', current_setting('test.r_up_fast')::uuid),
  ('r_down', current_setting('test.r_down')::uuid),
  ('r_down_fast', current_setting('test.r_down_fast')::uuid),
  ('r_aplus', current_setting('test.r_aplus')::uuid);

-- Author assignments (including one excused and one archived), and two exams.
insert into public.assignments(id, academy_id, academic_year_id, title, audience, level_id, max_score, part_count, created_by, updated_by, state, archived_at, archived_by) values
  (pg_temp.id('a1'), pg_temp.id('academy'), pg_temp.id('year'), 'Assignment 1', 'level', 'preparatory-3', 100, 1, pg_temp.id('owner'), pg_temp.id('owner'), 'active', null, null),
  (pg_temp.id('a2'), pg_temp.id('academy'), pg_temp.id('year'), 'Assignment 2', 'level', 'preparatory-3', 100, 1, pg_temp.id('owner'), pg_temp.id('owner'), 'active', null, null),
  (pg_temp.id('a3'), pg_temp.id('academy'), pg_temp.id('year'), 'Assignment 3', 'level', 'preparatory-3', 100, 1, pg_temp.id('owner'), pg_temp.id('owner'), 'active', null, null),
  (pg_temp.id('a4'), pg_temp.id('academy'), pg_temp.id('year'), 'Assignment 4', 'level', 'preparatory-3', 100, 1, pg_temp.id('owner'), pg_temp.id('owner'), 'active', null, null),
  (pg_temp.id('a5'), pg_temp.id('academy'), pg_temp.id('year'), 'Assignment 5', 'level', 'preparatory-3', 100, 1, pg_temp.id('owner'), pg_temp.id('owner'), 'active', null, null),
  (pg_temp.id('a6'), pg_temp.id('academy'), pg_temp.id('year'), 'Assignment 6', 'level', 'preparatory-3', 100, 1, pg_temp.id('owner'), pg_temp.id('owner'), 'active', null, null),
  (pg_temp.id('a7'), pg_temp.id('academy'), pg_temp.id('year'), 'Assignment 7', 'level', 'preparatory-3', 100, 1, pg_temp.id('owner'), pg_temp.id('owner'), 'active', null, null),
  (pg_temp.id('a_excused'), pg_temp.id('academy'), pg_temp.id('year'), 'Assignment Excused', 'level', 'preparatory-3', 100, 1, pg_temp.id('owner'), pg_temp.id('owner'), 'active', null, null),
  (pg_temp.id('a_arch'), pg_temp.id('academy'), pg_temp.id('year'), 'Assignment Archived', 'level', 'preparatory-3', 100, 1, pg_temp.id('owner'), pg_temp.id('owner'), 'archived', now(), pg_temp.id('owner'));

insert into public.exams(id, academy_id, academic_year_id, title, audience, level_id, time_limit_minutes, max_score, question_count, created_by, updated_by) values
  (pg_temp.id('e1'), pg_temp.id('academy'), pg_temp.id('year'), 'Exam 1', 'level', 'preparatory-3', 60, 50, 10, pg_temp.id('owner'), pg_temp.id('owner')),
  (pg_temp.id('e2'), pg_temp.id('academy'), pg_temp.id('year'), 'Exam 2', 'level', 'preparatory-3', 30, 20, 4, pg_temp.id('owner'), pg_temp.id('owner'));

-- Helper inserts for assignment publications.
insert into public.assignment_recipients(assignment_id, annual_student_record_id, academy_id, academic_year_id, work_status, received_at, published_revision) values
  (pg_temp.id('a1'), pg_temp.id('r_single'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '5 days', 1),
  (pg_temp.id('a_excused'), pg_temp.id('r_single'), pg_temp.id('academy'), pg_temp.id('year'), 'excused', null, 1),
  (pg_temp.id('a_arch'), pg_temp.id('r_single'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '1 day', 1),
  -- r_up: 70, 70, 70, 90 (via e2)
  (pg_temp.id('a1'), pg_temp.id('r_up'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '7 days', 1),
  (pg_temp.id('a2'), pg_temp.id('r_up'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '6 days', 1),
  (pg_temp.id('a3'), pg_temp.id('r_up'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '5 days', 1),
  -- r_up_fast: 55, 65, 75, 81, 91, 100, 100 (via e1)
  (pg_temp.id('a1'), pg_temp.id('r_up_fast'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '7 days', 1),
  (pg_temp.id('a2'), pg_temp.id('r_up_fast'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '6 days', 1),
  (pg_temp.id('a3'), pg_temp.id('r_up_fast'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '5 days', 1),
  (pg_temp.id('a4'), pg_temp.id('r_up_fast'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '4 days', 1),
  (pg_temp.id('a5'), pg_temp.id('r_up_fast'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '3 days', 1),
  (pg_temp.id('a6'), pg_temp.id('r_up_fast'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '2 days', 1),
  -- r_down: 90, 90, 90, 66
  (pg_temp.id('a1'), pg_temp.id('r_down'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '5 days', 1),
  (pg_temp.id('a2'), pg_temp.id('r_down'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '4 days', 1),
  (pg_temp.id('a3'), pg_temp.id('r_down'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '3 days', 1),
  (pg_temp.id('a4'), pg_temp.id('r_down'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '2 days', 1),
  -- r_down_fast: 96, 96, 96, 40 (via e1)
  (pg_temp.id('a1'), pg_temp.id('r_down_fast'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '5 days', 1),
  (pg_temp.id('a2'), pg_temp.id('r_down_fast'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '4 days', 1),
  (pg_temp.id('a3'), pg_temp.id('r_down_fast'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '3 days', 1),
  -- r_aplus: 96, 96, 96, 96
  (pg_temp.id('a1'), pg_temp.id('r_aplus'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '5 days', 1),
  (pg_temp.id('a2'), pg_temp.id('r_aplus'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '4 days', 1),
  (pg_temp.id('a3'), pg_temp.id('r_aplus'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '3 days', 1),
  (pg_temp.id('a4'), pg_temp.id('r_aplus'), pg_temp.id('academy'), pg_temp.id('year'), 'submitted', now() - interval '2 days', 1);

insert into public.assignment_result_publications(academy_id, academic_year_id, assignment_id, annual_student_record_id, revision, total, max_score, work_status, marks, feedback, content_hash, published_by, published_at) values
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a1'), pg_temp.id('r_single'), 1, 96, 100, 'submitted', '[]'::jsonb, '', 'h1', pg_temp.id('owner'), now() - interval '5 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a_excused'), pg_temp.id('r_single'), 1, 0, 100, 'excused', '[]'::jsonb, '', 'h2', pg_temp.id('owner'), now() - interval '2 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a_arch'), pg_temp.id('r_single'), 1, 10, 100, 'submitted', '[]'::jsonb, '', 'h3', pg_temp.id('owner'), now() - interval '1 day'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a1'), pg_temp.id('r_up'), 1, 70, 100, 'submitted', '[]'::jsonb, '', 'h4', pg_temp.id('owner'), now() - interval '7 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a2'), pg_temp.id('r_up'), 1, 70, 100, 'submitted', '[]'::jsonb, '', 'h4b', pg_temp.id('owner'), now() - interval '6 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a3'), pg_temp.id('r_up'), 1, 70, 100, 'submitted', '[]'::jsonb, '', 'h4c', pg_temp.id('owner'), now() - interval '5 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a1'), pg_temp.id('r_up_fast'), 1, 55, 100, 'submitted', '[]'::jsonb, '', 'h5', pg_temp.id('owner'), now() - interval '7 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a2'), pg_temp.id('r_up_fast'), 1, 65, 100, 'submitted', '[]'::jsonb, '', 'h5b', pg_temp.id('owner'), now() - interval '6 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a3'), pg_temp.id('r_up_fast'), 1, 75, 100, 'submitted', '[]'::jsonb, '', 'h5c', pg_temp.id('owner'), now() - interval '5 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a4'), pg_temp.id('r_up_fast'), 1, 81, 100, 'submitted', '[]'::jsonb, '', 'h5d', pg_temp.id('owner'), now() - interval '4 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a5'), pg_temp.id('r_up_fast'), 1, 91, 100, 'submitted', '[]'::jsonb, '', 'h5e', pg_temp.id('owner'), now() - interval '3 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a6'), pg_temp.id('r_up_fast'), 1, 100, 100, 'submitted', '[]'::jsonb, '', 'h5f', pg_temp.id('owner'), now() - interval '2 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a1'), pg_temp.id('r_down'), 1, 90, 100, 'submitted', '[]'::jsonb, '', 'h6', pg_temp.id('owner'), now() - interval '5 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a2'), pg_temp.id('r_down'), 1, 90, 100, 'submitted', '[]'::jsonb, '', 'h6b', pg_temp.id('owner'), now() - interval '4 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a3'), pg_temp.id('r_down'), 1, 90, 100, 'submitted', '[]'::jsonb, '', 'h6c', pg_temp.id('owner'), now() - interval '3 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a4'), pg_temp.id('r_down'), 1, 66, 100, 'submitted', '[]'::jsonb, '', 'h7', pg_temp.id('owner'), now() - interval '2 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a1'), pg_temp.id('r_down_fast'), 1, 96, 100, 'submitted', '[]'::jsonb, '', 'h8', pg_temp.id('owner'), now() - interval '5 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a2'), pg_temp.id('r_down_fast'), 1, 96, 100, 'submitted', '[]'::jsonb, '', 'h8b', pg_temp.id('owner'), now() - interval '4 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a3'), pg_temp.id('r_down_fast'), 1, 96, 100, 'submitted', '[]'::jsonb, '', 'h8c', pg_temp.id('owner'), now() - interval '3 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a1'), pg_temp.id('r_aplus'), 1, 96, 100, 'submitted', '[]'::jsonb, '', 'h9a', pg_temp.id('owner'), now() - interval '5 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a2'), pg_temp.id('r_aplus'), 1, 96, 100, 'submitted', '[]'::jsonb, '', 'h9b', pg_temp.id('owner'), now() - interval '4 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a3'), pg_temp.id('r_aplus'), 1, 96, 100, 'submitted', '[]'::jsonb, '', 'h9c', pg_temp.id('owner'), now() - interval '3 days'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('a4'), pg_temp.id('r_aplus'), 1, 96, 100, 'submitted', '[]'::jsonb, '', 'h9d', pg_temp.id('owner'), now() - interval '2 days');

-- Exam publications for r_up (18 / 20 = 90%), r_up_fast (50 / 50 = 100%) & r_down_fast (20 / 50 = 40%).
-- Work rows first, then the physical submissions they accept, then the acceptance and published revision.
insert into public.exam_work(exam_id, annual_student_record_id, academy_id, academic_year_id) values
  (pg_temp.id('e1'), pg_temp.id('r_up_fast'), pg_temp.id('academy'), pg_temp.id('year')),
  (pg_temp.id('e1'), pg_temp.id('r_down_fast'), pg_temp.id('academy'), pg_temp.id('year')),
  (pg_temp.id('e2'), pg_temp.id('r_up'), pg_temp.id('academy'), pg_temp.id('year'));
insert into public.exam_submissions(id, academy_id, academic_year_id, exam_id, annual_student_record_id, source, reason, submitted_at, processed_at, scoring_revision, confirmed_by) values
  (pg_temp.id('s_up_fast'), pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('e1'), pg_temp.id('r_up_fast'), 'physical', 'physical', now() - interval '1 day', now() - interval '1 day', 1, pg_temp.id('owner')),
  (pg_temp.id('s_down_fast'), pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('e1'), pg_temp.id('r_down_fast'), 'physical', 'physical', now() - interval '1 day', now() - interval '1 day', 1, pg_temp.id('owner')),
  (pg_temp.id('s_up'), pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('e2'), pg_temp.id('r_up'), 'physical', 'physical', now() - interval '1 day', now() - interval '1 day', 1, pg_temp.id('owner'));
update public.exam_work w set accepted_source = 'physical', accepted_submission_id = s.id, published_revision = 1
  from public.exam_submissions s where s.exam_id = w.exam_id and s.annual_student_record_id = w.annual_student_record_id;
insert into public.exam_result_publications(academy_id, academic_year_id, exam_id, annual_student_record_id, revision, total, max_score, scoring_revision, items, feedback, content_hash, automatic, published_by, published_at) values
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('e1'), pg_temp.id('r_up_fast'), 1, 50, 50, 1, '[]'::jsonb, '', 'eh1', false, pg_temp.id('owner'), now() - interval '1 day'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('e1'), pg_temp.id('r_down_fast'), 1, 20, 50, 1, '[]'::jsonb, '', 'eh2', false, pg_temp.id('owner'), now() - interval '1 day'),
  (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('e2'), pg_temp.id('r_up'), 1, 18, 20, 1, '[]'::jsonb, '', 'eh3', false, pg_temp.id('owner'), now() - interval '1 day');

-- Verify as instructor (ordinary staff member).
select pg_temp.act('instructor');
set local role authenticated;

select pg_temp.check(public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_empty')) is null, 'no results returns null');

select pg_temp.check(
  (public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_single')) -> 'tier') = 'null'::jsonb
  and public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_single')) ->> 'trend' = 'steady'
  and (public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_single')) ->> 'result_count')::int = 1,
  'fewer than 4 results ignores excused/archived and returns in-progress'
);

select pg_temp.check(
  public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_up')) ->> 'tier' = 'B'
  and public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_up')) ->> 'previous_tier' = 'C'
  and public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_up')) ->> 'trend' = 'up',
  'rising student C -> B shows up trend'
);

select pg_temp.check(
  public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_up_fast')) ->> 'tier' = 'B'
  and public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_up_fast')) ->> 'previous_tier' = 'B'
  and public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_up_fast')) ->> 'trend' = 'up_fast',
  '81% avg with recent 91/100/100 shows B with up_fast trend'
);

select pg_temp.check(
  public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_down')) ->> 'tier' = 'B'
  and public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_down')) ->> 'previous_tier' = 'A'
  and public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_down')) ->> 'trend' = 'down',
  'falling student A -> B shows down trend'
);

select pg_temp.check(
  public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_down_fast')) ->> 'tier' = 'B'
  and public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_down_fast')) ->> 'previous_tier' = 'A+'
  and public.get_student_standing(pg_temp.id('academy'), pg_temp.id('r_down_fast')) ->> 'trend' = 'down_fast',
  'rapidly falling student A+ -> B shows down_fast trend'
);

-- list_student_records includes standing, supports standing sort (with nulls/in-progress last), and filters by standing.
do $$
declare
  page_desc jsonb;
  page_asc jsonb;
  page_b jsonb;
  page_ip jsonb;
begin
  page_desc := public.list_student_records(
    pg_temp.id('academy'), pg_temp.id('year'), null, 'active', null, null, null, null,
    '[{"id":"standing","desc":true}]'::jsonb, 0, 15
  );
  if page_desc -> 'rows' -> 0 -> 'standing' ->> 'tier' <> 'A+' then
    raise exception 'Standing desc sort failed: %', page_desc -> 'rows' -> 0;
  end if;
  -- In-progress (no score) and no-standing rows tie on score, so their order between them follows the random ids.
  if page_desc -> 'rows' -> 5 -> 'standing' ->> 'score' is not null or page_desc -> 'rows' -> 6 -> 'standing' ->> 'score' is not null then
    raise exception 'Standing desc sort did not put unscored rows last';
  end if;

  page_asc := public.list_student_records(
    pg_temp.id('academy'), pg_temp.id('year'), null, 'active', null, null, null, null,
    '[{"id":"standing","desc":false}]'::jsonb, 0, 30
  );
  if (page_asc -> 'rows' -> 0 -> 'standing' ->> 'score')::numeric <> 75 then
    raise exception 'Standing asc sort failed: %', page_asc -> 'rows' -> 0;
  end if;
  -- In-progress (no score) and no-standing rows tie on score, so their order between them follows the random ids.
  if page_asc -> 'rows' -> 5 -> 'standing' ->> 'score' is not null or page_asc -> 'rows' -> 6 -> 'standing' ->> 'score' is not null then
    raise exception 'Standing asc sort did not put unscored rows last';
  end if;

  page_b := public.list_student_records(
    pg_temp.id('academy'), pg_temp.id('year'), null, 'active', null, null, null, null,
    '[{"id":"name","desc":false}]'::jsonb, 0, 20, '{}', false, null, 'B'
  );
  if (page_b ->> 'total')::int <> 4 then
    raise exception 'Standing B filter failed: %', page_b ->> 'total';
  end if;

  page_ip := public.list_student_records(
    pg_temp.id('academy'), pg_temp.id('year'), null, 'active', null, null, null, null,
    '[{"id":"name","desc":false}]'::jsonb, 0, 20, '{}', false, null, 'in_progress'
  );
  if (page_ip ->> 'total')::int <> 1 then
    raise exception 'Standing in_progress filter failed: %', page_ip ->> 'total';
  end if;
end $$;

-- Cross-academy and outsider rejection.
select pg_temp.act('outsider');
select pg_temp.expect_error(format('select public.get_student_standing(%L, %L)', pg_temp.id('academy'), pg_temp.id('r_single')), 'forbidden');
select pg_temp.expect_error(format('select public.get_student_standing(%L, %L)', pg_temp.id('other'), pg_temp.id('r_single')), 'not_found');

rollback;
