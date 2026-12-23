-- Question bank reuse (20261219130000): Instructor reads and denied management, suspended, cross-academy and
-- non-member callers, exact matching on normal assignment and exam saves (including image contents and PDF
-- visuals), changed copies, retries, failed saves, bank edits/archive/delete leaving copies intact, locked
-- structures keeping their links, JSON fixture provenance and the repeatable backfill. Runs in one transaction
-- that is rolled back. Concurrent saves serialize on a per-content advisory lock (not exercised here).

do $$ begin
  if not has_function_privilege('authenticated', 'public.create_exam_fixture(uuid, uuid, uuid, jsonb)', 'execute')
    or not has_function_privilege('authenticated', 'public.create_assignment_fixture(uuid, uuid, uuid, jsonb)', 'execute')
    or has_function_privilege('anon', 'public.create_exam_fixture(uuid, uuid, uuid, jsonb)', 'execute')
    or has_function_privilege('authenticated', 'public.record_question_image_digests(uuid, jsonb)', 'execute')
    or has_function_privilege('authenticated', 'public.missing_question_image_digests(uuid, uuid[])', 'execute')
    or has_function_privilege('authenticated', 'public.backfill_question_bank_links()', 'execute')
    or has_function_privilege('authenticated', 'public.question_bank_backfill_pending()', 'execute')
    or not has_function_privilege('service_role', 'public.record_question_image_digests(uuid, jsonb)', 'execute')
    or has_function_privilege('authenticated', 'edra_private.link_assessment_bank(text, uuid, text)', 'execute')
    or has_table_privilege('authenticated', 'public.question_bank_assessment_links', 'select')
    or has_table_privilege('anon', 'public.question_bank_assessment_links', 'select')
    or has_table_privilege('authenticated', 'edra_private.question_image_digests', 'select')
    or has_table_privilege('authenticated', 'public.question_bank_questions', 'insert')
    or has_table_privilege('authenticated', 'public.question_bank_questions', 'update') then
    raise exception 'Question bank reuse grants are wrong';
  end if;
end $$;

begin;

create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'expected error "%" but the statement succeeded: %', expected, statement using errcode = 'XX001';
exception
  when sqlstate 'XX001' then raise;
  when others then
    if sqlerrm not like expected then raise exception 'expected error "%" but got "%": %', expected, sqlerrm, statement; end if;
end;
$$;
create function pg_temp.check(ok boolean, message text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'Check failed: %', message; end if;
end;
$$;
create function pg_temp.as_user(id text) returns void language sql as $$ select set_config('request.jwt.claim.sub', id, true) $$;

insert into auth.users (id) values
  ('e1e10000-0000-4000-8000-000000000001'),  -- owner of S
  ('e1e10000-0000-4000-8000-000000000002'),  -- instructor of S
  ('e1e10000-0000-4000-8000-000000000003'),  -- suspended instructor of S
  ('e1e10000-0000-4000-8000-000000000004'),  -- owner of T
  ('e1e10000-0000-4000-8000-000000000005');  -- no membership (a student or parent account)
insert into public.academies (id, name, slug, icon, subject, created_by) values
  ('e1e1aaaa-0000-4000-8000-000000000001', 'Reuse S', 'reuse-s', 'school', 'Math', 'e1e10000-0000-4000-8000-000000000001'),
  ('e1e1aaaa-0000-4000-8000-000000000002', 'Reuse T', 'reuse-t', 'school', 'Math', 'e1e10000-0000-4000-8000-000000000004');
insert into public.academy_memberships (academy_id, user_id, role, created_by) values
  ('e1e1aaaa-0000-4000-8000-000000000001', 'e1e10000-0000-4000-8000-000000000001', 'owner', 'e1e10000-0000-4000-8000-000000000001'),
  ('e1e1aaaa-0000-4000-8000-000000000001', 'e1e10000-0000-4000-8000-000000000002', 'instructor', 'e1e10000-0000-4000-8000-000000000001'),
  ('e1e1aaaa-0000-4000-8000-000000000001', 'e1e10000-0000-4000-8000-000000000003', 'instructor', 'e1e10000-0000-4000-8000-000000000001'),
  ('e1e1aaaa-0000-4000-8000-000000000002', 'e1e10000-0000-4000-8000-000000000004', 'owner', 'e1e10000-0000-4000-8000-000000000004');
update public.academy_memberships set suspended_at = now(), suspended_by = 'e1e10000-0000-4000-8000-000000000001'
where user_id = 'e1e10000-0000-4000-8000-000000000003';
insert into public.academy_levels (academy_id, level_id, sort_order) values ('e1e1aaaa-0000-4000-8000-000000000001', 'preparatory-3', 9);

create function pg_temp.s() returns uuid language sql as $$ select 'e1e1aaaa-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.year() returns uuid language sql as $$
  select y.id from public.academic_years y where y.academy_id = pg_temp.s() and y.closed_at is null $$;
create function pg_temp.bank_count() returns bigint language sql security definer as $$
  select count(*) from public.question_bank_questions where academy_id = pg_temp.s() $$;
create function pg_temp.link(question uuid) returns uuid language sql security definer as $$
  select bank_question_id from public.question_bank_assessment_links where exam_question_id = question or assignment_question_id = question $$;
create function pg_temp.exam_q(exam uuid, n integer) returns uuid language sql security definer as $$
  select q.id from public.exam_questions q join public.exam_parts p on p.id = q.part_id where q.exam_id = exam order by p.position, q.position offset n - 1 limit 1 $$;
-- One exam part per argument; marks differ on purpose: they never affect matching.
create function pg_temp.exam_draft(parts jsonb) returns jsonb language sql as $$ select jsonb_build_object('title', 'Reuse', 'parts', parts) $$;
create function pg_temp.mcq(prompt text, correct integer, marks text default '1') returns jsonb language sql as $$
  select jsonb_build_object('prompt', prompt, 'model_answer', '', 'max_score', marks, 'choices', jsonb_build_array(
    jsonb_build_object('label', 'Two', 'is_correct', correct = 1), jsonb_build_object('label', 'Three', 'is_correct', correct = 2),
    jsonb_build_object('label', 'Four', 'is_correct', correct = 3))) $$;

-- Stored images: two identical files under different ids, one different file, one never digested.
insert into storage.objects (bucket_id, name) values
  ('assignment-images', 'e1e1aaaa-0000-4000-8000-000000000001/e1e1bbbb-0000-4000-8000-000000000001'),
  ('assignment-images', 'e1e1aaaa-0000-4000-8000-000000000001/e1e1bbbb-0000-4000-8000-000000000002'),
  ('assignment-images', 'e1e1aaaa-0000-4000-8000-000000000001/e1e1bbbb-0000-4000-8000-000000000003'),
  ('assignment-images', 'e1e1aaaa-0000-4000-8000-000000000001/e1e1bbbb-0000-4000-8000-000000000004'),
  ('assignment-images', 'e1e1aaaa-0000-4000-8000-000000000001/e1e1bbbb-0000-4000-8000-000000000005');
set local role service_role;
select pg_temp.check(public.record_question_image_digests(pg_temp.s(), jsonb_build_array(
  jsonb_build_object('id', 'e1e1bbbb-0000-4000-8000-000000000001', 'sha256', encode(sha256('same'::bytea), 'hex')),
  jsonb_build_object('id', 'e1e1bbbb-0000-4000-8000-000000000002', 'sha256', encode(sha256('same'::bytea), 'hex')),
  jsonb_build_object('id', 'e1e1bbbb-0000-4000-8000-000000000003', 'sha256', encode(sha256('other'::bytea), 'hex')),
  -- The PDF visual below is this JPEG's bytes.
  jsonb_build_object('id', 'e1e1bbbb-0000-4000-8000-000000000005', 'sha256', encode(sha256(decode('/9j/AAAA', 'base64')), 'hex')),
  -- Not a stored object of this academy: ignored.
  jsonb_build_object('id', 'e1e1bbbb-0000-4000-8000-0000000000ff', 'sha256', encode(sha256('x'::bytea), 'hex')))) = 4, 'records only stored objects');
select pg_temp.check(public.missing_question_image_digests(pg_temp.s(), array['e1e1bbbb-0000-4000-8000-000000000001', 'e1e1bbbb-0000-4000-8000-000000000004']::uuid[])
  = array['e1e1bbbb-0000-4000-8000-000000000004']::uuid[], 'reports the undigested image');
reset role;

-- A PDF entry with one visual, saved before any assessment.
insert into public.question_bank_questions (academy_id, id, created_by, payload) values
  (pg_temp.s(), 'e1e1cccc-0000-4000-8000-000000000001', 'e1e10000-0000-4000-8000-000000000001', jsonb_build_object(
    'prompt', 'Read the chart', 'choices', jsonb_build_array(jsonb_build_object('key', 'a', 'text', 'Up'), jsonb_build_object('key', 'b', 'text', 'Down')),
    'answer', 'b', 'topic', null, 'section', null, 'printedNumber', '4', 'source', jsonb_build_object('file', 'b.pdf', 'page', 1, 'continuationPages', '[]'::jsonb),
    'visuals', jsonb_build_array(jsonb_build_object('description', 'Chart', 'page', 1,
      'bounds', jsonb_build_object('top', 0, 'bottom', 1, 'left', 0, 'right', 1), 'image', 'data:image/jpeg;base64,/9j/AAAA'))));
select pg_temp.check((select content_hash is not null and origin = 'pdf' from public.question_bank_questions where id = 'e1e1cccc-0000-4000-8000-000000000001'), 'PDF entry hashed');

set local role authenticated;

-- Instructor: creates an exam; complete authored questions become bank entries with assessment provenance.
select pg_temp.as_user('e1e10000-0000-4000-8000-000000000002');
select public.create_exam(pg_temp.s(), pg_temp.year(), 'e1e1dddd-0000-4000-8000-000000000001', pg_temp.exam_draft(jsonb_build_array(
  jsonb_build_object('title', 'Sheet', 'kind', 'question_sheet', 'questions', jsonb_build_array(
    pg_temp.mcq('What is 1 + 1?', 1),
    pg_temp.mcq('Look {{image:e1e1bbbb-0000-4000-8000-000000000001}} here', 2),
    pg_temp.mcq('Unfinished', 0),
    -- The picked PDF question: its figure on its own line after the prompt.
    jsonb_build_object('prompt', E'Read the chart\n{{image:e1e1bbbb-0000-4000-8000-000000000005}}', 'model_answer', '', 'max_score', '3', 'choices', jsonb_build_array(
      jsonb_build_object('label', 'Up', 'is_correct', false), jsonb_build_object('label', 'Down', 'is_correct', true))),
    pg_temp.mcq('Never digested {{image:e1e1bbbb-0000-4000-8000-000000000004}}', 1))),
  jsonb_build_object('title', 'Essay', 'kind', 'written_work', 'questions', jsonb_build_array(
    jsonb_build_object('prompt', 'Explain gravity', 'model_answer', 'Mass attracts', 'max_score', '5'))))));
reset role;
do $$
declare v_exam uuid := 'e1e1dddd-0000-4000-8000-000000000001';
begin
  perform pg_temp.check(pg_temp.link(pg_temp.exam_q(v_exam, 1)) is not null, 'plain MCQ linked');
  perform pg_temp.check(pg_temp.link(pg_temp.exam_q(v_exam, 2)) is not null, 'MCQ with a digested image linked');
  perform pg_temp.check(pg_temp.link(pg_temp.exam_q(v_exam, 3)) is null, 'incomplete question (no key) not linked');
  perform pg_temp.check(pg_temp.link(pg_temp.exam_q(v_exam, 4)) = 'e1e1cccc-0000-4000-8000-000000000001', 'copy of a PDF entry reuses it by figure bytes');
  perform pg_temp.check(pg_temp.link(pg_temp.exam_q(v_exam, 5)) is null, 'undigested image stays unlinked');
  perform pg_temp.check(pg_temp.link(pg_temp.exam_q(v_exam, 6)) is not null, 'written question linked');
  perform pg_temp.check(pg_temp.bank_count() = 4, 'three new entries beside the PDF one');
  perform pg_temp.check((select bool_and(origin = 'assessment' and origin_assessment_type = 'exam' and origin_assessment_id = v_exam
    and payload->'source' = 'null'::jsonb and payload->'visuals' = '[]'::jsonb and created_by = 'e1e10000-0000-4000-8000-000000000002')
    from public.question_bank_questions where academy_id = pg_temp.s() and origin <> 'pdf'), 'assessment provenance, no fake PDF evidence');
  perform pg_temp.check((select payload->>'modelAnswer' from public.question_bank_questions where id = pg_temp.link(pg_temp.exam_q(v_exam, 6))) = 'Mass attracts', 'model answer kept');
  perform pg_temp.check((select payload->>'answer' from public.question_bank_questions where id = pg_temp.link(pg_temp.exam_q(v_exam, 1))) = 'A', 'key kept');
  perform pg_temp.check((select count(*) from public.question_bank_backfill_pending() where question_id = pg_temp.exam_q(v_exam, 5) and reason = 'image_digest_missing') = 1,
    'reported as needing a digest');
end $$;

-- Exact reuse in another exam: marks, positions and image ids differ, content is the same. A different key does not match.
set local role authenticated;
select pg_temp.as_user('e1e10000-0000-4000-8000-000000000001');
select public.create_exam(pg_temp.s(), pg_temp.year(), 'e1e1dddd-0000-4000-8000-000000000002', pg_temp.exam_draft(jsonb_build_array(
  jsonb_build_object('title', 'Again', 'kind', 'question_sheet', 'questions', jsonb_build_array(
    pg_temp.mcq('Look {{image:e1e1bbbb-0000-4000-8000-000000000002}} here', 2, '7'),
    pg_temp.mcq('  What is 1 + 1?  ', 1, '4'),
    pg_temp.mcq('What is 1 + 1?', 2),
    pg_temp.mcq('Look {{image:e1e1bbbb-0000-4000-8000-000000000003}} here', 2))))));
-- A retry of the same create replays it: the stored exam comes back unchanged and nothing new is created
-- (create_exam returns the existing exam without a replay flag; the entry count is checked below).
select pg_temp.check(public.create_exam(pg_temp.s(), pg_temp.year(), 'e1e1dddd-0000-4000-8000-000000000002', pg_temp.exam_draft('[]'))->>'id'
  = 'e1e1dddd-0000-4000-8000-000000000002', 'replay returns the stored exam');
select pg_temp.check(pg_temp.exam_q('e1e1dddd-0000-4000-8000-000000000002', 4) is not null, 'replay keeps the stored questions');
reset role;
do $$
declare a uuid := 'e1e1dddd-0000-4000-8000-000000000001'; b uuid := 'e1e1dddd-0000-4000-8000-000000000002';
begin
  perform pg_temp.check(pg_temp.link(pg_temp.exam_q(b, 1)) = pg_temp.link(pg_temp.exam_q(a, 2)), 'same image bytes at the same place match');
  perform pg_temp.check(pg_temp.link(pg_temp.exam_q(b, 2)) = pg_temp.link(pg_temp.exam_q(a, 1)), 'marks, position and outer whitespace ignored');
  perform pg_temp.check(pg_temp.link(pg_temp.exam_q(b, 3)) <> pg_temp.link(pg_temp.exam_q(a, 1)), 'a different key is a different entry');
  perform pg_temp.check(pg_temp.link(pg_temp.exam_q(b, 4)) <> pg_temp.link(pg_temp.exam_q(a, 2)), 'different image bytes are a different entry');
  perform pg_temp.check(pg_temp.bank_count() = 6, 'two new entries only');
end $$;

-- A failed save (stale version) writes nothing; an edit resolves only the changed copy.
set local role authenticated;
select pg_temp.as_user('e1e10000-0000-4000-8000-000000000002');
select pg_temp.expect_error($s$ select public.update_exam(pg_temp.s(), 'e1e1dddd-0000-4000-8000-000000000002', 99, pg_temp.exam_draft('[{"title":"New","kind":"written_work","questions":[{"prompt":"Brand new","max_score":"1"}]}]')) $s$, 'exam_conflict');
reset role;
select pg_temp.check(pg_temp.bank_count() = 6, 'failed save left no entries');
do $$
declare
  v_exam uuid := 'e1e1dddd-0000-4000-8000-000000000001';
  v_json jsonb := (select edra_private.exam_json(v_exam));
  v_before uuid := pg_temp.link(pg_temp.exam_q(v_exam, 6));
  v_first uuid := pg_temp.link(pg_temp.exam_q(v_exam, 1));
  v_draft jsonb;
begin
  -- The stored draft with ids, the written question's prompt changed.
  v_draft := jsonb_build_object('title', 'Reuse', 'parts', (select jsonb_agg(jsonb_build_object('id', p->'id', 'title', p->'title', 'kind', p->'kind',
    'questions', (select jsonb_agg(jsonb_build_object('id', q->'id', 'max_score', q->'max_score', 'model_answer', coalesce(q->'model_answer', '""'),
      'prompt', case when q->>'prompt' = 'Explain gravity' then to_jsonb('Explain gravity briefly'::text) else q->'prompt' end,
      'choices', coalesce((select jsonb_agg(jsonb_build_object('id', c->'id', 'label', c->'label', 'is_correct', c->'is_correct') order by n)
        from jsonb_array_elements(q->'choices') with ordinality x(c, n)), '[]'::jsonb)) order by m)
      from jsonb_array_elements(p->'questions') with ordinality y(q, m))) order by k)
    from jsonb_array_elements(v_json->'parts') with ordinality z(p, k)));
  perform set_config('test.draft', v_draft::text, true);
  perform set_config('test.version', v_json->>'version', true);
  perform set_config('test.before', v_before::text, true);
  perform set_config('test.first', v_first::text, true);
end $$;
set local role authenticated;
select pg_temp.as_user('e1e10000-0000-4000-8000-000000000002');
select public.update_exam(pg_temp.s(), 'e1e1dddd-0000-4000-8000-000000000001', current_setting('test.version')::integer, current_setting('test.draft')::jsonb);
reset role;
do $$
declare v_exam uuid := 'e1e1dddd-0000-4000-8000-000000000001';
begin
  perform pg_temp.check(pg_temp.link(pg_temp.exam_q(v_exam, 6)) <> current_setting('test.before')::uuid, 'changed copy resolved separately');
  perform pg_temp.check(exists (select 1 from public.question_bank_questions where id = current_setting('test.before')::uuid), 'previous entry kept');
  perform pg_temp.check(pg_temp.link(pg_temp.exam_q(v_exam, 1)) = current_setting('test.first')::uuid, 'unchanged copies keep their link');
end $$;

-- Assignments: only Question Sheet questions with authored prompts are linked; numbered slots are not.
set local role authenticated;
select pg_temp.as_user('e1e10000-0000-4000-8000-000000000002');
select public.create_assignment(pg_temp.s(), pg_temp.year(), 'e1e1dddd-0000-4000-8000-000000000003', jsonb_build_object(
  'title', 'Homework', 'instructions', '', 'due_at', null, 'audience', 'level', 'level_id', 'preparatory-3', 'parts', jsonb_build_array(
    jsonb_build_object('title', 'Sheet', 'kind', 'online_questions', 'questions', jsonb_build_array(jsonb_build_object('prompt', 'What is 1 + 1?', 'max_score', '2',
      'choices', jsonb_build_array(jsonb_build_object('label', 'Two', 'is_correct', true), jsonb_build_object('label', 'Three', 'is_correct', false),
        jsonb_build_object('label', 'Four', 'is_correct', false))))),
    jsonb_build_object('title', 'Bubbles', 'kind', 'answer_sheet', 'questions', jsonb_build_array(jsonb_build_object('prompt', '', 'max_score', '1',
      'choices', jsonb_build_array(jsonb_build_object('label', '', 'is_correct', true), jsonb_build_object('label', '', 'is_correct', false))))),
    jsonb_build_object('title', 'Written', 'kind', 'file_upload', 'questions', jsonb_build_array(jsonb_build_object('max_score', '5'))))));
reset role;
do $$
declare v_count integer;
begin
  select count(*) into v_count from public.question_bank_assessment_links l join public.assignment_part_questions q on q.id = l.assignment_question_id
  where q.assignment_id = 'e1e1dddd-0000-4000-8000-000000000003';
  perform pg_temp.check(v_count = 1, 'one assignment link');
  perform pg_temp.check((select l.bank_question_id from public.question_bank_assessment_links l join public.assignment_part_questions q on q.id = l.assignment_question_id
    where q.assignment_id = 'e1e1dddd-0000-4000-8000-000000000003') = pg_temp.link(pg_temp.exam_q('e1e1dddd-0000-4000-8000-000000000001', 1)), 'same content across types matches');
end $$;

-- Instructor reads active questions; management, the archive and other academies stay closed.
update public.question_bank_questions set archived_at = now() where id = 'e1e1cccc-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.as_user('e1e10000-0000-4000-8000-000000000002');
select pg_temp.check((public.list_question_bank_questions(pg_temp.s(), null, '', 0, 50, false)->>'total')::integer = 6, 'instructor lists active questions');
select pg_temp.check((public.get_question_bank_collections(pg_temp.s())->>'archived')::integer = 0, 'archive count hidden from instructors');
select pg_temp.check(public.get_question_bank_question(pg_temp.s(), 'e1e1cccc-0000-4000-8000-000000000001') is null, 'archived question hidden');
select pg_temp.check((select count(*) from public.question_bank_questions where academy_id = pg_temp.s()) = 6, 'RLS hides archived rows');
select pg_temp.expect_error($s$ select public.list_question_bank_questions(pg_temp.s(), null, '', 0, 50, true) $s$, 'forbidden');
select pg_temp.expect_error($s$ select public.update_question_bank_question(pg_temp.s(), current_setting('test.first')::uuid, '{"prompt":"x","choices":[],"answer":null,"modelAnswer":""}') $s$, 'forbidden');
select pg_temp.expect_error($s$ select public.set_question_bank_archived(pg_temp.s(), array[current_setting('test.first')::uuid], true) $s$, 'forbidden');
select pg_temp.expect_error($s$ select public.delete_question_bank_questions(pg_temp.s(), array[current_setting('test.first')::uuid]) $s$, 'forbidden');
select pg_temp.expect_error($s$ select public.create_question_bank_collection(pg_temp.s(), gen_random_uuid(), 'topic', 'Algebra') $s$, 'forbidden');
select pg_temp.expect_error($s$ select public.get_question_bank_lessons(pg_temp.s()) $s$, 'forbidden');
-- Links have no grants for authenticated users: direct reads are refused outright.
select pg_temp.expect_error($s$ select count(*) from public.question_bank_assessment_links $s$, 'permission denied%');
select pg_temp.as_user('e1e10000-0000-4000-8000-000000000003');
select pg_temp.expect_error($s$ select public.list_question_bank_questions(pg_temp.s(), null, '', 0, 50, false) $s$, 'forbidden');
select pg_temp.check((select count(*) from public.question_bank_questions where academy_id = pg_temp.s()) = 0, 'suspended instructor reads nothing');
select pg_temp.as_user('e1e10000-0000-4000-8000-000000000004');
select pg_temp.expect_error($s$ select public.get_question_bank_collections(pg_temp.s()) $s$, 'forbidden');
select pg_temp.check((select count(*) from public.question_bank_questions where academy_id = pg_temp.s()) = 0, 'other academy reads nothing');
select pg_temp.as_user('e1e10000-0000-4000-8000-000000000005');
select pg_temp.expect_error($s$ select public.get_question_bank_question(pg_temp.s(), current_setting('test.first')::uuid) $s$, 'forbidden');
select pg_temp.check((select count(*) from public.question_bank_questions) = 0, 'non-members read nothing');
-- A manager still sees the archive.
select pg_temp.as_user('e1e10000-0000-4000-8000-000000000001');
select pg_temp.check((public.list_question_bank_questions(pg_temp.s(), null, '', 0, 50, true)->>'total')::integer = 1, 'manager lists the archive');
-- Bank edits and deletion never touch assessment copies.
select public.update_question_bank_question(pg_temp.s(), current_setting('test.first')::uuid, '{"prompt":"Edited in the bank","choices":[{"key":"A","text":"Two"},{"key":"B","text":"Three"},{"key":"C","text":"Four"}],"answer":"C","modelAnswer":""}');
select public.delete_question_bank_questions(pg_temp.s(), array['e1e1cccc-0000-4000-8000-000000000001'::uuid]);
reset role;
do $$
declare v_exam uuid := 'e1e1dddd-0000-4000-8000-000000000001';
begin
  perform pg_temp.check((select prompt from public.exam_questions where id = pg_temp.exam_q(v_exam, 1)) = 'What is 1 + 1?', 'bank edit leaves the copy');
  perform pg_temp.check((select bool_and(is_correct = (position = 1)) from public.exam_choices where question_id = pg_temp.exam_q(v_exam, 1)), 'bank key edit leaves the copy key');
  perform pg_temp.check((select prompt from public.exam_questions where id = pg_temp.exam_q(v_exam, 4)) like 'Read the chart%', 'deleted entry leaves the copy');
  perform pg_temp.check(pg_temp.link(pg_temp.exam_q(v_exam, 4)) is null
    and exists (select 1 from public.question_bank_assessment_links where exam_question_id = pg_temp.exam_q(v_exam, 4)), 'link forgets a deleted entry');
end $$;

-- A locked structure keeps its links: a key correction stays local to the assessment.
-- exams_lock_shape: a locked structure requires started work.
update public.exams set work_started_at = now(), structure_locked_at = now() where id = 'e1e1dddd-0000-4000-8000-000000000002';
-- exam_choices_one_correct is checked per row, so clear the old key before setting the new one.
update public.exam_choices set is_correct = false where question_id = pg_temp.exam_q('e1e1dddd-0000-4000-8000-000000000002', 2) and is_correct;
update public.exam_choices set is_correct = true where question_id = pg_temp.exam_q('e1e1dddd-0000-4000-8000-000000000002', 2) and position = 3;
select set_config('test.locked', pg_temp.link(pg_temp.exam_q('e1e1dddd-0000-4000-8000-000000000002', 2))::text, true);
select set_config('test.count', pg_temp.bank_count()::text, true);
select edra_private.link_assessment_bank('exam', 'e1e1dddd-0000-4000-8000-000000000002');
select pg_temp.check(pg_temp.link(pg_temp.exam_q('e1e1dddd-0000-4000-8000-000000000002', 2)) = current_setting('test.locked')::uuid
  and pg_temp.bank_count() = current_setting('test.count')::bigint, 'correction keeps the link and creates nothing');

-- Backfill is repeatable: once a digest exists, the pending question links; running again changes nothing.
set local role service_role;
select public.record_question_image_digests(pg_temp.s(), jsonb_build_array(
  jsonb_build_object('id', 'e1e1bbbb-0000-4000-8000-000000000004', 'sha256', encode(sha256('fourth'::bytea), 'hex'))));
select pg_temp.check(public.backfill_question_bank_links() = 0, 'nothing left after backfill');
select pg_temp.check(public.backfill_question_bank_links() = 0, 'backfill repeatable');
reset role;
select pg_temp.check(pg_temp.link(pg_temp.exam_q('e1e1dddd-0000-4000-8000-000000000001', 5)) is not null, 'backfilled image question linked');

-- JSON fixtures: only in a registered synthetic academy, recorded with JSON provenance.
set local role authenticated;
select pg_temp.as_user('e1e10000-0000-4000-8000-000000000002');
select pg_temp.expect_error($s$ select public.create_exam_fixture(pg_temp.s(), pg_temp.year(), gen_random_uuid(), pg_temp.exam_draft('[]')) $s$, 'validation');
reset role;
insert into edra_private.dev_runs(id, project_ref, recipe_version, seed, reference_date, student_count, scenario_hash, developer_id, academy_id, state, ready_at)
  values ('e1e1eeee-0000-4000-8000-000000000001', repeat('a', 20), 'test', 'test', current_date, 20, repeat('a', 64), 'e1e10000-0000-4000-8000-000000000001', pg_temp.s(), 'ready', now());
set local role authenticated;
select pg_temp.as_user('e1e10000-0000-4000-8000-000000000002');
select public.create_exam_fixture(pg_temp.s(), pg_temp.year(), 'e1e1dddd-0000-4000-8000-000000000004', pg_temp.exam_draft(jsonb_build_array(
  jsonb_build_object('title', 'Fixture', 'kind', 'written_work', 'questions', jsonb_build_array(jsonb_build_object('prompt', 'From JSON', 'max_score', '1'))))));
-- The retried fixture save replays without duplicating.
select public.create_exam_fixture(pg_temp.s(), pg_temp.year(), 'e1e1dddd-0000-4000-8000-000000000004', pg_temp.exam_draft('[]'));
reset role;
select pg_temp.check((select count(*) from public.question_bank_questions where academy_id = pg_temp.s() and origin = 'json'
  and origin_assessment_id = 'e1e1dddd-0000-4000-8000-000000000004') = 1, 'one JSON entry');
select pg_temp.check((select opens_at is null and work_started_at is null from public.exams where id = 'e1e1dddd-0000-4000-8000-000000000004'), 'fixture opens no window');

rollback;
