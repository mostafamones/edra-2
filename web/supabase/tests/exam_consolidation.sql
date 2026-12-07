-- Exam consolidation (20261201120000_exam_consolidation_compat.sql, 20261201130000_quiz_retirement.sql):
-- the quiz retirement fence, unused-quiz conversion (timer rule, rerun, work abort, attachments,
-- working drafts, immutable revisions), lesson-attached exam entitlement (none, active, expired,
-- revoked without fallback, wrong academy), standalone exams, exam prerequisites, lesson progress and
-- earned exam answer material. Disposable GitHub Actions database only; everything rolls back.
begin;
do $$ begin
  if (select count(*) from edra_db_test.target)<>1 or not exists(select 1 from edra_db_test.target where name like 'edra-db-check-%') then raise exception 'Isolated Edra test target required'; end if;
end $$;

-- Grants: the conversion and entitlement helpers are private.
do $$ begin
  if has_function_privilege('authenticated', 'edra_private.convert_unused_quizzes()', 'execute')
    or has_function_privilege('authenticated', 'edra_private.exam_content_access(uuid, uuid)', 'execute')
    or has_function_privilege('authenticated', 'edra_private.exam_answer_qualified(uuid, uuid)', 'execute')
    or has_function_privilege('authenticated', 'edra_private.exam_reference(text, text)', 'execute')
    or has_table_privilege('authenticated', 'edra_private.quiz_exam_conversions', 'select') then
    raise exception 'Exam consolidation grants are wrong';
  end if;
end $$;

create temporary table cx_ids(name text primary key, id uuid not null default gen_random_uuid());
insert into cx_ids(name) values ('owner'),('outsider'),('s1'),('s2'),('academy'),('academy-b'),('lesson'),('next'),('video'),('answer-video'),
  ('ux'),('sx'),('answer-item'),('exam-item'),('q-timer'),('q-none'),('q-work'),('draft-lesson');
grant select on cx_ids to authenticated;
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.cx_ids where name = label $$;
create function pg_temp.act(label text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('edra.verified_session', '', true);
  perform set_config('request.jwt.claim.sub', pg_temp.id(label)::text, true);
end $$;
create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Exam consolidation check failed: %', label; end if; end $$;
create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then
    if position(expected in sqlerrm) > 0 then return; end if;
    raise exception 'Expected %, received %: %', expected, sqlerrm, statement;
  end;
  raise exception 'Expected % but operation succeeded: %', expected, statement;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Retirement fence: no path writes quiz rows; content cannot attach or create quizzes.

select pg_temp.check(not exists (select 1 from cron.job where jobname = 'edra-quiz-deadlines'), 'quiz deadline worker unscheduled');
select pg_temp.check(exists (select 1 from cron.job where jobname = 'edra-exam-deadlines'), 'exam deadline worker kept');
select pg_temp.check((select count(*) from pg_trigger where tgfoid = 'edra_private.reject_quiz_write'::regproc and tgenabled <> 'D') = 20, 'every quiz table fenced');

insert into auth.users(id) select id from cx_ids where name in ('owner','outsider','s1','s2');
insert into public.academies(id, name, slug, icon, subject, created_by) values
  (pg_temp.id('academy'), 'Consolidation A', 'cx-a-' || pg_temp.id('academy'), 'school', 'Math', pg_temp.id('owner')),
  (pg_temp.id('academy-b'), 'Consolidation B', 'cx-b-' || pg_temp.id('academy-b'), 'school', 'Math', pg_temp.id('outsider'));
insert into cx_ids(name, id) select 'year', id from public.academic_years where academy_id = pg_temp.id('academy');
insert into public.academy_memberships(academy_id, user_id, role, created_by) values
  (pg_temp.id('academy'), pg_temp.id('owner'), 'owner', pg_temp.id('owner')),
  (pg_temp.id('academy-b'), pg_temp.id('outsider'), 'owner', pg_temp.id('outsider'));
insert into public.academy_levels(academy_id, level_id, sort_order) values (pg_temp.id('academy'), 'secondary-1', 0);

select pg_temp.act('owner');
select pg_temp.expect_error(format($s$select public.create_quiz(%L, %L, gen_random_uuid(), '{"title":"Late","audience":"level","level_id":"secondary-1","parts":[]}')$s$,
  pg_temp.id('academy'), pg_temp.id('year')), 'quiz_retired');
select pg_temp.expect_error(format($s$insert into public.quizzes(id, academy_id, academic_year_id, title, created_by, updated_by) values (gen_random_uuid(), %L, %L, 'Direct', %L, %L)$s$,
  pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('owner'), pg_temp.id('owner')), 'quiz_retired');
select public.create_content_lesson(pg_temp.id('academy'), pg_temp.id('year'), 'secondary-1', null, pg_temp.id('draft-lesson'), 'Draft lesson');
select pg_temp.expect_error(format('select public.create_content_assessment(%L, %L, 1, ''quiz'', ''Quiz'')', pg_temp.id('academy'), pg_temp.id('draft-lesson')), 'quiz_retired');
select pg_temp.expect_error(format('insert into public.content_assessments(academy_id, lesson_id, kind, assessment_id) values (%L, %L, ''quiz'', gen_random_uuid())',
  pg_temp.id('academy'), pg_temp.id('draft-lesson')), 'content_assessments_kind_check');
select pg_temp.expect_error(format('select public.set_assessment_label(%L, ''quiz'', gen_random_uuid(), gen_random_uuid(), true)', pg_temp.id('academy')), '');

-- ---------------------------------------------------------------------------------------------
-- Students, a published lesson with an attached exam and its answer video, a standalone exam.

insert into cx_ids(name, id) select 'rec-' || label,
  (public.create_student_record(pg_temp.id('academy'), pg_temp.id('year'), 'Consolidation ' || label, '0108827000' || n, '01188279999', 'secondary-1', null, null, 'online_only')).id
from (values ('s1', 1), ('s2', 2)) v(label, n);
update public.academy_student_profiles p set user_id = pg_temp.id(substr(x.name, 5)), linked_at = now()
from public.annual_student_records r join cx_ids x on x.id = r.id and x.name in ('rec-s1', 'rec-s2')
where r.academy_student_profile_id = p.id;
select public.start_year_learning(pg_temp.id('academy'), pg_temp.id('year'));

create function pg_temp.exam_draft(title text) returns jsonb language sql as $$
  select jsonb_build_object('title', title, 'instructions', '', 'solution_notes', 'Notes', 'audience', 'level', 'level_id', 'secondary-1',
    'time_limit_minutes', 30, 'parts', jsonb_build_array(jsonb_build_object('title', 'Part', 'kind', 'question_sheet', 'questions', jsonb_build_array(
      jsonb_build_object('prompt', 'Pick', 'max_score', '1', 'choices', jsonb_build_array(
        jsonb_build_object('label', 'Right', 'is_correct', true), jsonb_build_object('label', 'Wrong'))))))) $$;
select public.create_exam(pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('ux'), pg_temp.exam_draft('Lesson exam'));
select public.create_exam(pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('sx'), pg_temp.exam_draft('Standalone exam'));

do $$ declare doc jsonb; begin
  perform public.create_content_lesson(pg_temp.id('academy'), pg_temp.id('year'), 'secondary-1', null, pg_temp.id('lesson'), 'Lesson');
  insert into public.content_assets(id, academy_id, lesson_id, created_by, kind, name, mime_type, status, playback_id, duration_seconds) values
    (pg_temp.id('video'), pg_temp.id('academy'), pg_temp.id('lesson'), pg_temp.id('owner'), 'video', 'Lesson', 'video/mp4', 'ready', 'test-playback', 100),
    (pg_temp.id('answer-video'), pg_temp.id('academy'), pg_temp.id('lesson'), pg_temp.id('owner'), 'video', 'Solution', 'video/mp4', 'ready', 'test-answer', 100);
  doc := jsonb_build_object('title', 'Lesson', 'description', '', 'items', jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'kind', 'explanation', 'title', 'Lesson', 'assetId', pg_temp.id('video')),
    jsonb_build_object('id', pg_temp.id('exam-item'), 'kind', 'assessment', 'title', 'Lesson exam', 'assessmentKind', 'exam', 'assessmentId', pg_temp.id('ux')),
    jsonb_build_object('id', pg_temp.id('answer-item'), 'kind', 'answer', 'title', 'Solution', 'assetId', pg_temp.id('answer-video'),
      'assessmentKind', 'exam', 'assessmentId', pg_temp.id('ux'))));
  perform public.save_content_lesson(pg_temp.id('academy'), pg_temp.id('lesson'), 1, doc);
  perform public.change_content_lesson(pg_temp.id('academy'), pg_temp.id('lesson'), 2, 'publish');
end $$;
reset role;
update public.exams set opens_at = now() - interval '1 minute', closes_at = now() + interval '1 hour', actual_closes_at = now() + interval '62 minutes'
where id in (pg_temp.id('ux'), pg_temp.id('sx'));
select pg_temp.check(edra_private.exam_lesson(pg_temp.id('ux')) = pg_temp.id('lesson') and edra_private.exam_lesson(pg_temp.id('sx')) is null, 'published attachment resolves its lesson');

-- Prerequisite: the next lesson requires the lesson exam's accepted submission.
select pg_temp.act('owner');
do $$ declare video uuid := gen_random_uuid(); begin
  perform public.create_content_lesson(pg_temp.id('academy'), pg_temp.id('year'), 'secondary-1', null, pg_temp.id('next'), 'Next');
  insert into public.content_assets(id, academy_id, lesson_id, created_by, kind, name, mime_type, status, playback_id, duration_seconds)
    values (video, pg_temp.id('academy'), pg_temp.id('next'), pg_temp.id('owner'), 'video', 'Next lesson', 'video/mp4', 'ready', 'test-next', 100);
  perform public.save_content_lesson(pg_temp.id('academy'), pg_temp.id('next'), 1, jsonb_build_object('title', 'Next', 'description', '',
    'items', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'kind', 'explanation', 'title', 'Lesson', 'assetId', video)),
    'prerequisites', jsonb_build_array(jsonb_build_object('lessonId', pg_temp.id('lesson'), 'kind', 'exam', 'assessmentId', pg_temp.id('ux')))));
  perform public.change_content_lesson(pg_temp.id('academy'), pg_temp.id('next'), 2, 'publish');
end $$;
select pg_temp.expect_error(format('select public.save_content_lesson(%L, %L, 3, %L)', pg_temp.id('academy'), pg_temp.id('next'),
  jsonb_build_object('title', 'Next', 'description', '', 'items', '[]'::jsonb, 'prerequisites', jsonb_build_array(
    jsonb_build_object('lessonId', pg_temp.id('lesson'), 'kind', 'exam', 'assessmentId', pg_temp.id('sx'))))), 'invalid_prerequisite');
select pg_temp.check((select count(*) from jsonb_array_elements(public.get_content_requirement_options(pg_temp.id('academy'), pg_temp.id('next'))->'lessons'->0->'assessments') a
  where a->>'kind' = 'exam' and a->>'id' = pg_temp.id('ux')::text) = 1, 'staff prerequisite options offer the lesson exam');

-- ---------------------------------------------------------------------------------------------
-- Without a lesson grant: standalone only.

set local role authenticated;
select pg_temp.act('s1');
select pg_temp.check((select array_agg((i->>'exam_id')::uuid) from jsonb_array_elements(public.list_my_exams(pg_temp.id('academy'), 25, 0)->'items') i)
  = array[pg_temp.id('sx')], 'only the standalone exam is discoverable without lesson access');
select pg_temp.expect_error(format('select public.get_my_exam_overview(%L, %L)', pg_temp.id('academy'), pg_temp.id('ux')), 'not_found');
select pg_temp.expect_error(format('select public.start_my_exam(%L, %L)', pg_temp.id('academy'), pg_temp.id('ux')), 'content_unavailable');
select pg_temp.expect_error(format('select public.enter_my_exam(%L, %L, null)', pg_temp.id('academy'), pg_temp.id('ux')), 'content_unavailable');
select pg_temp.expect_error(format('select public.get_my_exam(%L)', pg_temp.id('ux')), 'content_unavailable');
select pg_temp.expect_error(format('select public.start_exam_attempt(%L)', pg_temp.id('ux')), 'content_unavailable');
select pg_temp.expect_error(format('select public.get_my_exam_review(%L, %L)', pg_temp.id('academy'), pg_temp.id('ux')), 'not_found');
select pg_temp.check(public.get_my_exam_overview(pg_temp.id('academy'), pg_temp.id('sx')) is not null, 'standalone exam needs no lesson grant');
reset role;
select pg_temp.check((select count(*) from public.exam_attempts where exam_id = pg_temp.id('ux')) = 0, 'denied starts wrote no work');

-- ---------------------------------------------------------------------------------------------
-- With an active grant: discovery, start, lesson item availability; another student stays denied.

-- A grant that started an hour ago (issued grants start at command time, after this transaction's now()).
insert into cx_ids(name) values ('first-grant');
insert into public.content_access_accounts(academy_id, academic_year_id, annual_record_id, lesson_id)
  values (pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('rec-s1'), pg_temp.id('lesson'));
insert into public.content_access_grants(id, academy_id, academic_year_id, annual_record_id, lesson_id, kind, actor_id, issued_at, starts_at, expires_at, duration_seconds)
  values (pg_temp.id('first-grant'), pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('rec-s1'), pg_temp.id('lesson'), 'staff', pg_temp.id('owner'),
    now() - interval '1 hour', now() - interval '1 hour', now() + interval '7 days', 7 * 86400 + 3600);
update public.content_access_accounts set current_grant_id = pg_temp.id('first-grant') where lesson_id = pg_temp.id('lesson') and annual_record_id = pg_temp.id('rec-s1');
set local role authenticated;
select pg_temp.act('s1');
select pg_temp.check(pg_temp.id('ux') = any(select (i->>'exam_id')::uuid from jsonb_array_elements(public.list_my_exams(pg_temp.id('academy'), 25, 0)->'items') i),
  'granted attached exam is discoverable');
select pg_temp.check(public.get_my_exam_overview(pg_temp.id('academy'), pg_temp.id('ux'))->>'action' = 'start', 'granted attached exam can start');
select pg_temp.expect_error(format('select public.get_my_exam_overview(%L, %L)', pg_temp.id('academy-b'), pg_temp.id('ux')), '');
do $$ declare lesson jsonb := public.get_my_content_lesson(pg_temp.id('academy'), pg_temp.id('lesson')); item jsonb; answer jsonb; begin
  select i into item from jsonb_array_elements(lesson->'items') i where i->>'id' = pg_temp.id('exam-item')::text;
  select i into answer from jsonb_array_elements(lesson->'items') i where i->>'id' = pg_temp.id('answer-item')::text;
  perform pg_temp.check(item->>'assessmentKind' = 'exam' and item->>'assessmentId' = pg_temp.id('ux')::text and (item->>'available')::boolean, 'lesson exam item opens');
  perform pg_temp.check(not (answer->>'available')::boolean, 'answer locked before submission and closure');
  perform pg_temp.check(lesson->'progress'->>'completed' = '0', 'nothing complete yet');
end $$;
select pg_temp.check(public.start_my_exam(pg_temp.id('academy'), pg_temp.id('ux')) is not null, 'granted student starts');
reset role;
select pg_temp.check((select count(*) from public.exam_attempts where exam_id = pg_temp.id('ux') and annual_student_record_id = pg_temp.id('rec-s1')) = 1, 'one attempt');
set local role authenticated;
select pg_temp.act('s1');
do $$ declare lesson jsonb := public.get_my_content_lesson(pg_temp.id('academy'), pg_temp.id('lesson')); begin
  perform pg_temp.check(lesson->'progress'->>'completed' = '0', 'a started attempt is not completion');
end $$;
select pg_temp.act('s2');
select pg_temp.expect_error(format('select public.start_my_exam(%L, %L)', pg_temp.id('academy'), pg_temp.id('ux')), 'content_unavailable');
reset role;

-- Accepted online submission: completion and the prerequisite; answer still waits for closure.
select pg_temp.check(not edra_private.content_requirements_met(pg_temp.id('next'), pg_temp.id('rec-s1')), 'prerequisite unmet before submission');
select edra_private.submit_exam_attempt_for(pg_temp.id('ux'), pg_temp.id('rec-s1'), gen_random_uuid());
select pg_temp.check(edra_private.content_requirements_met(pg_temp.id('next'), pg_temp.id('rec-s1')), 'accepted exam submission meets the prerequisite');
select pg_temp.check(not edra_private.content_requirements_met(pg_temp.id('next'), pg_temp.id('rec-s2')), 'other student still unmet');
set local role authenticated;
select pg_temp.act('s1');
select pg_temp.check(public.get_my_content_lesson(pg_temp.id('academy'), pg_temp.id('lesson'))->'progress'->>'completed' = '1', 'accepted submission completes the item');
select pg_temp.expect_error(format('select public.authorize_content_material(%L, %L, %L)', pg_temp.id('academy'), pg_temp.id('lesson'), pg_temp.id('answer-item')), 'material_unavailable');
reset role;

-- Actual closure qualifies online work: the answer video signs. Expiry keeps it; revocation does not.
update public.exams set opens_at = now() - interval '3 hours', closes_at = now() - interval '1 hour', actual_closes_at = now() - interval '58 minutes'
where id = pg_temp.id('ux');
set local role authenticated;
select pg_temp.act('s1');
select pg_temp.check(public.authorize_content_material(pg_temp.id('academy'), pg_temp.id('lesson'), pg_temp.id('answer-item'))->>'playbackId' = 'test-answer', 'qualified answer video signs');
select pg_temp.act('s2');
select pg_temp.expect_error(format('select public.authorize_content_material(%L, %L, %L)', pg_temp.id('academy'), pg_temp.id('lesson'), pg_temp.id('answer-item')), '');
reset role;

insert into public.content_access_grants(id, academy_id, academic_year_id, annual_record_id, lesson_id, kind, actor_id, issued_at, starts_at, expires_at, duration_seconds)
values (gen_random_uuid(), pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('rec-s1'), pg_temp.id('lesson'), 'staff', pg_temp.id('owner'),
  now() - interval '2 days', now() - interval '2 days', now() - interval '1 day', 86400)
returning id as expired_id \gset
update public.content_access_accounts set current_grant_id = :'expired_id' where lesson_id = pg_temp.id('lesson') and annual_record_id = pg_temp.id('rec-s1');
set local role authenticated;
select pg_temp.act('s1');
select pg_temp.check(public.get_my_exam_overview(pg_temp.id('academy'), pg_temp.id('ux')) is not null, 'expired explanation access keeps the exam');
select pg_temp.check(public.authorize_content_material(pg_temp.id('academy'), pg_temp.id('lesson'), pg_temp.id('answer-item')) is not null, 'expiry keeps earned answers');
reset role;

insert into public.content_access_revocations(id, grant_id, actor_id, reason) values (gen_random_uuid(), :'expired_id', pg_temp.id('owner'), 'Test revocation');
select pg_temp.check(not exists (select 1 from public.content_access_revocations where grant_id = pg_temp.id('first-grant')), 'the older grant is unrevoked');
set local role authenticated;
select pg_temp.act('s1');
select pg_temp.expect_error(format('select public.get_my_exam_overview(%L, %L)', pg_temp.id('academy'), pg_temp.id('ux')), 'not_found');
select pg_temp.expect_error(format('select public.get_my_exam_review(%L, %L)', pg_temp.id('academy'), pg_temp.id('ux')), 'not_found');
select pg_temp.expect_error(format('select public.authorize_content_material(%L, %L, %L)', pg_temp.id('academy'), pg_temp.id('lesson'), pg_temp.id('answer-item')), 'material_unavailable');
select pg_temp.check(not (select (i->>'available')::boolean from jsonb_array_elements(public.get_my_content_lesson(pg_temp.id('academy'), pg_temp.id('lesson'))->'items') i
  where i->>'id' = pg_temp.id('answer-item')::text), 'revoked current grant does not fall back to the older grant');
reset role;
select pg_temp.check((select count(*) from public.exam_submissions where exam_id = pg_temp.id('ux') and annual_student_record_id = pg_temp.id('rec-s1')) = 1, 'revocation keeps the accepted work');

-- ---------------------------------------------------------------------------------------------
-- Conversion of unused quizzes (fence lifted inside this rolled-back transaction only).

do $lift$ declare t record; begin
  for t in select tgrelid::regclass as rel, tgname from pg_trigger where tgfoid = 'edra_private.reject_quiz_write'::regproc and not tgisinternal loop
    execute format('alter table %s disable trigger %I', t.rel, t.tgname);
  end loop;
end $lift$;
alter table public.content_assessments drop constraint content_assessments_kind_check;
insert into public.quizzes(id, academy_id, academic_year_id, title, audience, level_id, time_limit_minutes, opens_at, closes_at, actual_closes_at,
  availability_updated_by, availability_updated_at, created_by, updated_by) values
  (pg_temp.id('q-timer'), pg_temp.id('academy'), pg_temp.id('year'), 'Timed quiz', 'level', 'secondary-1', 45,
    now() + interval '1 day', now() + interval '2 days', now() + interval '2 days 2 minutes', pg_temp.id('owner'), now(), pg_temp.id('owner'), pg_temp.id('owner')),
  (pg_temp.id('q-none'), pg_temp.id('academy'), pg_temp.id('year'), 'Untimed quiz', 'level', 'secondary-1', null, null, null, null, null, null, pg_temp.id('owner'), pg_temp.id('owner'));
insert into cx_ids(name) values ('q-part'), ('q-question');
insert into public.quiz_parts(id, academy_id, quiz_id, position, title, kind) values (pg_temp.id('q-part'), pg_temp.id('academy'), pg_temp.id('q-none'), 1, 'Part', 'question_sheet');
insert into public.quiz_questions(id, academy_id, quiz_id, part_id, position, prompt, model_answer, max_score)
  values (pg_temp.id('q-question'), pg_temp.id('academy'), pg_temp.id('q-none'), pg_temp.id('q-part'), 1, 'Two plus two', 'Four', 2);
insert into public.quiz_choices(academy_id, quiz_id, question_id, position, label, is_correct) values
  (pg_temp.id('academy'), pg_temp.id('q-none'), pg_temp.id('q-question'), 1, '4', true),
  (pg_temp.id('academy'), pg_temp.id('q-none'), pg_temp.id('q-question'), 2, '5', false);
insert into public.labels(id, academy_id, name, color, domain) values (gen_random_uuid(), pg_temp.id('academy'), 'Practice', 'blue', 'assessments') returning id as label_id \gset
insert into public.quiz_labels(academy_id, quiz_id, label_id) values (pg_temp.id('academy'), pg_temp.id('q-none'), :'label_id');
insert into public.content_assessments(academy_id, lesson_id, kind, assessment_id) values (pg_temp.id('academy'), pg_temp.id('draft-lesson'), 'quiz', pg_temp.id('q-none'));
update public.content_lessons set draft = draft || jsonb_build_object('items', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'kind', 'assessment',
  'title', 'Untimed quiz', 'assessmentKind', 'quiz', 'assessmentId', pg_temp.id('q-none'))))
where id = pg_temp.id('draft-lesson');
create temporary table cx_revisions as select lesson_id, revision, md5(document::text) as hash from public.content_revisions;

select pg_temp.check(edra_private.convert_unused_quizzes() = '{"converted": 2, "skipped": 0}'::jsonb, 'two unused quizzes converted');
select pg_temp.check(edra_private.convert_unused_quizzes() = '{"converted": 0, "skipped": 2}'::jsonb, 'conversion is rerunnable');
select pg_temp.check((select time_limit_minutes = 45 and opens_at is null and closes_at is null from public.exams where id = pg_temp.id('q-timer')),
  'configured timer kept, availability cleared');
select pg_temp.check((select time_limit_minutes = 20 and max_score = 2 and question_count = 1 and archived_at is null from public.exams where id = pg_temp.id('q-none')),
  'missing timer becomes 20 minutes; structure totals kept');
select pg_temp.check((select count(*) from public.exam_choices c join public.exam_questions q on q.id = c.question_id
  where q.id = pg_temp.id('q-question') and q.prompt = 'Two plus two' and q.model_answer = 'Four' and (c.label = '4') = c.is_correct) = 2, 'questions, choices and keys kept');
select pg_temp.check(exists (select 1 from public.exam_labels where exam_id = pg_temp.id('q-none') and label_id = :'label_id'), 'labels kept');
select pg_temp.check((select count(*) from public.quizzes where id in (pg_temp.id('q-timer'), pg_temp.id('q-none')) and archived_at is not null) = 2, 'source quizzes archived');
select pg_temp.check((select configured_time_limit_minutes is null and time_limit_minutes = 20 from edra_private.quiz_exam_conversions where quiz_id = pg_temp.id('q-none')), 'mapping records the timer rule');
select pg_temp.check(exists (select 1 from public.content_assessments where kind = 'exam' and assessment_id = pg_temp.id('q-none'))
  and not exists (select 1 from public.content_assessments where kind = 'quiz'), 'attachment follows the exam');
select pg_temp.check((select bool_and(i->>'assessmentKind' = 'exam') from public.content_lessons u, jsonb_array_elements(u.draft->'items') i
  where u.id = pg_temp.id('draft-lesson') and i->>'kind' = 'assessment'), 'working draft points at the exam');
select pg_temp.check(not exists (select 1 from public.content_revisions v join cx_revisions o using (lesson_id, revision) where md5(v.document::text) <> o.hash),
  'immutable revisions unchanged');
select pg_temp.check(edra_private.exam_reference('quiz', pg_temp.id('q-none')::text) = pg_temp.id('q-none')
  and edra_private.exam_reference('quiz', gen_random_uuid()::text) is null, 'legacy references resolve only through the mapping');
alter table public.content_assessments add constraint content_assessments_kind_check check (kind in ('assignment', 'exam'));

-- Work on an unconverted quiz aborts the whole conversion.
insert into public.quizzes(id, academy_id, academic_year_id, title, audience, level_id, created_by, updated_by)
  values (pg_temp.id('q-work'), pg_temp.id('academy'), pg_temp.id('year'), 'Used quiz', 'level', 'secondary-1', pg_temp.id('owner'), pg_temp.id('owner'));
insert into public.quiz_work(quiz_id, annual_student_record_id, academy_id, academic_year_id)
  values (pg_temp.id('q-work'), pg_temp.id('rec-s1'), pg_temp.id('academy'), pg_temp.id('year'));
select pg_temp.expect_error('select edra_private.convert_unused_quizzes()', 'quiz_work_present');
select pg_temp.check(not exists (select 1 from public.exams where id = pg_temp.id('q-work')), 'aborted conversion wrote nothing');

alter table public.quiz_labels enable trigger quiz_labels_retired;
select pg_temp.expect_error(format('delete from public.quiz_labels where label_id = %L', :'label_id'), 'quiz_retired');
set local role authenticated;
select pg_temp.act('owner');
select pg_temp.check(public.delete_label(pg_temp.id('academy'), :'label_id', false) = '{"status":"confirm","uses":1}'::jsonb,
  'a converted quiz label is counted once, on its exam');
select pg_temp.check(public.delete_label(pg_temp.id('academy'), :'label_id', true) = '{"status":"deleted","uses":1}'::jsonb,
  'confirmed deletion cascades despite the retired association');
reset role;
select pg_temp.check(not exists (select 1 from public.exam_labels where label_id = :'label_id')
  and not exists (select 1 from public.quiz_labels where label_id = :'label_id')
  and exists (select 1 from public.quizzes where id = pg_temp.id('q-none') and archived_at is not null),
  'deletion removes both links and preserves the archived quiz');

rollback;
select 'Exam consolidation checks passed' as result;
