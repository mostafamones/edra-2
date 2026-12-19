-- Results authorization, correction history, pending records and review gates on disposable CI.
begin;

do $$ begin
  if (select count(*) from edra_db_test.target) <> 1
    or not exists(select 1 from edra_db_test.target where name like 'edra-db-check-%')
    then raise exception 'Isolated Edra test target required'; end if;
end $$;

create function public.edra_test_start_fixture_year() returns trigger language plpgsql as $$
begin
  new.student_learning_started_at := coalesce(new.student_learning_started_at, now());
  new.student_learning_start_source := coalesce(new.student_learning_start_source, 'legacy');
  return new;
end $$;
create trigger edra_test_fixture_year_started before insert on public.academic_years
for each row execute function public.edra_test_start_fixture_year();

create temporary table result_ids(name text primary key, id uuid not null default gen_random_uuid());
insert into result_ids(name) values ('owner'), ('other-owner'), ('student'), ('peer'), ('academy'), ('other-academy'),
  ('corrected'), ('assignment-pending'), ('peer-work'), ('other-work'), ('exam-published'), ('exam-pending'),
  ('submission-published'), ('submission-pending');
grant select on result_ids to authenticated;
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.result_ids where name = label $$;
create function pg_temp.act(label text) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.id(label)::text, true) $$;
create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Student Results assertion failed: %', label; end if; end $$;
create function pg_temp.fails(statement text, expected text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then
    if sqlerrm = expected then return; end if;
    raise exception 'Expected %, got %', expected, sqlerrm;
  end;
  raise exception 'Expected refusal: %', expected;
end $$;
create function pg_temp.item(doc jsonb, label text) returns jsonb language sql as $$
  select x from jsonb_array_elements(doc->'items') x where x->>'id' = pg_temp.id(label)::text
$$;

select pg_temp.check(not has_function_privilege('anon', 'public.list_my_student_results(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.list_my_student_results(uuid)', 'execute'), 'execute grants');

insert into auth.users(id) select id from result_ids where name in ('owner', 'other-owner', 'student', 'peer');
insert into public.academies(id, name, slug, icon, subject, created_by)
  select id, 'Results ' || name, 'results-' || id, 'school', 'Math',
    pg_temp.id(case when name = 'other-academy' then 'other-owner' else 'owner' end)
  from result_ids where name in ('academy', 'other-academy');
insert into public.academy_memberships(academy_id, user_id, role, created_by)
  select id,
    pg_temp.id(case when name = 'other-academy' then 'other-owner' else 'owner' end),
    'owner',
    pg_temp.id(case when name = 'other-academy' then 'other-owner' else 'owner' end)
  from result_ids where name in ('academy', 'other-academy');
insert into result_ids(name, id)
  select a.name || '-year', y.id from result_ids a join public.academic_years y on y.academy_id = a.id;
insert into public.academy_levels(academy_id, level_id, sort_order)
  select id, 'preparatory-3', 9 from result_ids where name in ('academy', 'other-academy');
select pg_temp.act('owner');
insert into result_ids(name, id) select row_label, (public.create_student_record(pg_temp.id('academy'), pg_temp.id('academy-year'), row_label,
  '0107235111' || digit, '01107235000', 'preparatory-3', null, null, 'in_person')).id
from (values ('student-record', '1'), ('peer-record', '2')) records(row_label, digit);
select pg_temp.act('other-owner');
insert into result_ids(name, id) values ('other-record', (public.create_student_record(pg_temp.id('other-academy'), pg_temp.id('other-academy-year'), 'other-record',
  '01072351113', '01107235000', 'preparatory-3', null, null, 'in_person')).id);
update public.academy_student_profiles p set user_id = pg_temp.id(case when x.name = 'peer-record' then 'peer' else 'student' end), linked_at = now()
from public.annual_student_records r join result_ids x on x.id = r.id and x.name like '%-record'
where r.academy_student_profile_id = p.id;

select pg_temp.act('owner');
select public.create_assignment(pg_temp.id('academy'), pg_temp.id('academy-year'), pg_temp.id(label), jsonb_build_object(
  'title', label, 'audience', 'level', 'level_id', 'preparatory-3', 'parts', jsonb_build_array(
    jsonb_build_object('title', 'Written', 'kind', 'file_upload', 'questions',
      jsonb_build_array(jsonb_build_object('prompt', '', 'max_score', '10'))))))
from unnest(array['corrected', 'assignment-pending', 'peer-work']) label;
select pg_temp.act('other-owner');
select public.create_assignment(pg_temp.id('other-academy'), pg_temp.id('other-academy-year'), pg_temp.id('other-work'), jsonb_build_object(
  'title', 'other-work', 'audience', 'level', 'level_id', 'preparatory-3', 'parts', jsonb_build_array(
    jsonb_build_object('title', 'Written', 'kind', 'file_upload', 'questions',
      jsonb_build_array(jsonb_build_object('prompt', '', 'max_score', '10'))))));
select pg_temp.act('owner');
insert into public.assignment_recipients(assignment_id, annual_student_record_id, academy_id, academic_year_id, work_status, received_at, published_revision, feedback)
  select pg_temp.id(label), pg_temp.id(student), pg_temp.id(academy), pg_temp.id(academy || '-year'),
    'submitted'::public.assignment_work_status, now() - interval '17 days', revision, 'PRIVATE DRAFT FEEDBACK'
  from (values ('corrected', 'student-record', 'academy', 2), ('assignment-pending', 'student-record', 'academy', 0),
    ('peer-work', 'peer-record', 'academy', 1), ('other-work', 'other-record', 'other-academy', 1)) work(label, student, academy, revision)
  on conflict (assignment_id, annual_student_record_id) do update set work_status = excluded.work_status,
    received_at = excluded.received_at, published_revision = excluded.published_revision, feedback = excluded.feedback;
insert into public.assignment_result_publications(academy_id, academic_year_id, assignment_id, annual_student_record_id, revision,
  total, max_score, work_status, marks, feedback, content_hash, previous_total, previous_work_status, previous_marks, published_by, published_at)
  select r.academy_id, r.academic_year_id, r.assignment_id, r.annual_student_record_id, edition, 5 + edition, 10, 'submitted'::public.assignment_work_status,
    '[]'::jsonb, 'Official feedback', 'fixture-' || edition, case when edition = 2 then 6 end,
    case when edition = 2 then 'submitted'::public.assignment_work_status end, case when edition = 2 then '[]'::jsonb end,
    pg_temp.id(case when r.academy_id = pg_temp.id('other-academy') then 'other-owner' else 'owner' end), now() - (15 - edition) * interval '1 day'
  from public.assignment_recipients r
  join result_ids x on x.id = r.assignment_id
  join result_ids recipient on recipient.id = r.annual_student_record_id
  cross join lateral generate_series(1, r.published_revision) edition;

select public.create_exam(pg_temp.id('academy'), pg_temp.id('academy-year'), pg_temp.id(x), jsonb_build_object(
  'title', x, 'audience', 'level', 'level_id', 'preparatory-3', 'time_limit_minutes', 30, 'parts', jsonb_build_array(
    jsonb_build_object('title', 'Written', 'kind', 'written_work', 'questions',
      jsonb_build_array(jsonb_build_object('prompt', 'PRIVATE QUESTION', 'model_answer', 'PRIVATE SOLUTION', 'max_score', '10'))))))
from unnest(array['exam-published', 'exam-pending']) x;
update public.exams set opens_at = now() - interval '2 hours', closes_at = now() + interval '1 hour', actual_closes_at = now() + interval '62 minutes'
where academy_id = pg_temp.id('academy');
insert into public.exam_work(exam_id, annual_student_record_id, academy_id, academic_year_id, feedback)
  select id, pg_temp.id('student-record'), academy_id, academic_year_id, 'PRIVATE EXAM FEEDBACK'
  from public.exams where academy_id = pg_temp.id('academy');
insert into public.exam_submissions(id, academy_id, academic_year_id, exam_id, annual_student_record_id, source, reason,
  submitted_at, processed_at, scoring_revision, confirmed_by)
  select pg_temp.id(case when w.exam_id = pg_temp.id('exam-published') then 'submission-published' else 'submission-pending' end),
    w.academy_id, w.academic_year_id, w.exam_id, w.annual_student_record_id, 'physical'::public.exam_source, 'physical'::public.exam_finalization_reason, now() - interval '1 hour', now(),
    z.scoring_revision, pg_temp.id('owner')
  from public.exam_work w join public.exams z on z.id = w.exam_id where w.academy_id = pg_temp.id('academy');
update public.exam_work w set accepted_source = 'physical', accepted_submission_id = s.id,
  published_revision = case when w.exam_id = pg_temp.id('exam-published') then 1 else 0 end
from public.exam_submissions s where s.exam_id = w.exam_id and s.annual_student_record_id = w.annual_student_record_id
  and w.academy_id = pg_temp.id('academy');
insert into public.exam_result_publications(academy_id, academic_year_id, exam_id, annual_student_record_id, revision,
  total, max_score, scoring_revision, items, feedback, content_hash, automatic, published_by)
  select w.academy_id, w.academic_year_id, w.exam_id, w.annual_student_record_id, 1, 8, 10, z.scoring_revision,
    '[{"score":8}]'::jsonb, 'PRIVATE EXAM PUBLICATION FEEDBACK', 'fixture', false, pg_temp.id('owner')
  from public.exam_work w join public.exams z on z.id = w.exam_id where w.exam_id = pg_temp.id('exam-published');

set local role authenticated;
select pg_temp.fails('select public.list_my_student_results()', 'student_unavailable');
select pg_temp.act('student');
do $$
declare page jsonb := public.list_my_student_results(pg_temp.id('academy'));
  official jsonb := pg_temp.item(page, 'corrected');
  pending jsonb := pg_temp.item(page, 'assignment-pending');
  exam jsonb := pg_temp.item(page, 'exam-published');
begin
  perform pg_temp.check(jsonb_array_length(public.list_my_student_results()->'items') = 5, 'All includes both academies');
  perform pg_temp.check(jsonb_array_length(page->'items') = 4 and pg_temp.item(page, 'peer-work') is null, 'only own records in one academy');
  perform pg_temp.check(official->>'total' = '7.00' and official->>'feedback' = 'Official feedback'
    and (official->>'publishedAt')::timestamptz = now() - interval '14 days'
    and (official->>'correctedAt')::timestamptz = now() - interval '13 days', 'latest correction keeps first publication date');
  perform pg_temp.check(pending->>'status' = 'pending' and not (pending ? 'total') and pending->>'openWork' = 'false', 'physical pending is total-free and read-only');
  perform pg_temp.check(exam->>'review' = 'locked' and exam->>'openWork' = 'true', 'published exam before closure');
  perform pg_temp.check(pg_temp.item(page, 'exam-pending')->>'status' = 'pending' and page::text not like '%PRIVATE%', 'pending and published exams expose no private material');
end $$;

select pg_temp.act('peer');
select pg_temp.check(jsonb_array_length(public.list_my_student_results()->'items') = 1, 'peer can read only their own result');
select pg_temp.fails(format('select public.list_my_student_results(%L)', pg_temp.id('other-academy')), 'academy_not_found');
reset role;

update public.exams set closes_at = now() - interval '30 minutes', actual_closes_at = now() - interval '28 minutes'
where academy_id = pg_temp.id('academy');
set local role authenticated;
select pg_temp.act('student');
select pg_temp.check(pg_temp.item(public.list_my_student_results(), 'exam-published')->>'review' = 'released'
  and pg_temp.item(public.list_my_student_results(), 'exam-pending')->>'review' = 'locked', 'closure releases a published exam only');
reset role;

-- Exercise restrictions independently, retaining the same official publication history.
savepoint inaccessible_exam;
insert into public.content_programs(id, academy_id, academic_year_id, level_id)
values (pg_temp.id('exam-published'), pg_temp.id('academy'), pg_temp.id('academy-year'), 'preparatory-3');
insert into public.content_lessons(id, academy_id, program_id, created_by, draft)
values (pg_temp.id('exam-published'), pg_temp.id('academy'), pg_temp.id('exam-published'), pg_temp.id('owner'),
  '{"title":"Locked lesson","description":"","items":[]}');
insert into public.content_assessments(academy_id, lesson_id, kind, assessment_id)
values (pg_temp.id('academy'), pg_temp.id('exam-published'), 'exam', pg_temp.id('exam-published'));
set local role authenticated;
select pg_temp.check((select x->>'status' = 'published' and x->>'openWork' = 'false' and x->>'review' = 'unavailable'
  from jsonb_array_elements(public.list_my_student_results(pg_temp.id('academy'))->'items') x
  where x->>'id' = pg_temp.id('exam-published')::text), 'unpublished lesson removes exam access but preserves the total');
rollback to savepoint inaccessible_exam;

savepoint archived_assessments;
update public.exams set archived_at = now(), archived_by = pg_temp.id('owner') where id = pg_temp.id('exam-published');
update public.assignments set state = 'archived', archived_at = now(), archived_by = pg_temp.id('owner')
where id = pg_temp.id('corrected');
set local role authenticated;
select pg_temp.check(pg_temp.item(public.list_my_student_results(), 'exam-published') is null
  and pg_temp.item(public.list_my_student_results(), 'corrected') is null, 'archived assessments leave Results');
rollback to savepoint archived_assessments;

savepoint withdrawn_student;
update public.annual_student_records set archived_at = now() where id = pg_temp.id('student-record');
set local role authenticated;
select pg_temp.check(not exists (
  select 1 from jsonb_array_elements(public.list_my_student_results(pg_temp.id('academy'))->'items') x
  where x->>'status' = 'pending' or x->>'openWork' = 'true' or x->>'review' = 'released'
), 'withdrawal removes pending submissions and learning links');
rollback to savepoint withdrawn_student;

savepoint before_learning;
alter table public.academic_years disable trigger academic_years_learning_start;
update public.academic_years set student_learning_started_at = null, student_learning_start_source = null
where id = pg_temp.id('academy-year');
alter table public.academic_years enable trigger academic_years_learning_start;
set local role authenticated;
select pg_temp.check(not exists (
  select 1 from jsonb_array_elements(public.list_my_student_results(pg_temp.id('academy'))->'items') x
  where x->>'status' = 'pending' or x->>'openWork' = 'true' or x->>'review' = 'released'
), 'no learning links before teaching starts');
rollback to savepoint before_learning;

update public.academy_student_profiles p set access_suspended_at = now()
from public.annual_student_records r where r.id = pg_temp.id('student-record') and p.id = r.academy_student_profile_id;
set local role authenticated;
select pg_temp.act('student');
do $$ declare page jsonb := public.list_my_student_results(pg_temp.id('academy')); begin
  perform pg_temp.check(jsonb_array_length(page->'items') = 2, 'suspension keeps official records only');
  perform pg_temp.check(pg_temp.item(page, 'exam-published')->>'review' = 'unavailable'
    and not exists (select 1 from jsonb_array_elements(page->'items') x where x->>'openWork' = 'true' or x->>'submittedAt' is not null),
    'suspended response has no Work or review access');
  perform pg_temp.check(pg_temp.item(public.list_my_student_results(), 'other-work')->>'openWork' = 'true', 'other academy remains active');
end $$;
reset role;

update public.academic_years set closed_at = now() where id = pg_temp.id('academy-year');
set local role authenticated;
select pg_temp.act('student');
select pg_temp.check(public.list_my_student_results(pg_temp.id('academy'))->'items' = '[]'::jsonb, 'closed year exposes no results');
reset role;

rollback;
