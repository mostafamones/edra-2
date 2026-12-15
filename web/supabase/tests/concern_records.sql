-- Concern records (20261223160000_concern_records.sql): grants; message records in formal concerns, the Staff room and
-- private chats (records only or with text, order, limits, duplicates, retries, edits, deletion, quotes and the
-- notification event); concern records through creation and settings (management participants only, ongoing formal
-- concerns only, history, idempotency, cap); live projection (current names, unavailable placeholders, cross-academy
-- refusal, non-member reads); and the picker (null concern for management creation only). All fixtures roll back.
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
begin if ok is not true then raise exception 'Concern records check failed: %', label; end if; end $$;
create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected rejection: %', expected using errcode = 'XX001';
exception when sqlstate 'XX001' then raise;
  when others then if sqlerrm not like expected then raise exception 'Expected %, got %', expected, sqlerrm; end if;
end $$;
create temporary table cr_ids(name text primary key, id uuid not null default gen_random_uuid());
insert into cr_ids(name) values ('owner'),('admin'),('member'),('outsider'),('academy'),('other'),('content-year'),
  ('thread'),('retry'),('lesson'),('a1'),('x1'),('g1'),('g-other'),('m1'),('m2'),('m3'),('m4'),('m5'),('m6'),('m7'),('m8'),
  ('direct'),('d1'),('d2'),('r1'),('r-other'),('settle');
grant select on pg_temp.cr_ids to authenticated;
create temporary table cr_vals(name text primary key, v jsonb not null);
grant select, insert on pg_temp.cr_vals to authenticated;
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.cr_ids where name=label $$;
create function pg_temp.val(label text) returns jsonb language sql as $$ select v from pg_temp.cr_vals where name=label $$;
create function pg_temp.q(label text) returns text language sql as $$ select quote_literal(pg_temp.id(label)) $$;
create function pg_temp.act(label text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', coalesce(pg_temp.id(label)::text,''), true)
$$;
create function pg_temp.ref(kind text, label text) returns jsonb language sql as $$ select jsonb_build_object('kind', kind, 'id', pg_temp.id(label)) $$;

-- Grants --------------------------------------------------------------------------------------------
do $$ begin
  if has_table_privilege('authenticated','public.concern_message_records','select')
    or has_table_privilege('authenticated','public.concern_message_records','insert')
    or has_table_privilege('anon','public.concern_message_records','select')
    or has_function_privilege('anon','public.concern_record_search(uuid,uuid,text,integer)','execute')
    or has_function_privilege('anon','public.update_concern_links(uuid,uuid,jsonb,jsonb)','execute')
    or not has_function_privilege('authenticated','public.update_concern_links(uuid,uuid,jsonb,jsonb)','execute')
    or has_function_privilege('anon','public.create_concern_with_records(uuid,uuid,uuid,text,text,uuid[],boolean,uuid[],jsonb)','execute')
    or not has_function_privilege('authenticated','public.send_concern_message(uuid,uuid,uuid,text,uuid,uuid[],uuid[],jsonb)','execute')
    or has_function_privilege('authenticated','edra_private.concern_strip_record(uuid,text,uuid)','execute')
    or has_function_privilege('authenticated','edra_private.concern_record(uuid,text,uuid)','execute')
    or has_function_privilege('authenticated','edra_private.concern_record_candidates(uuid,text,text)','execute')
    or has_function_privilege('authenticated','edra_private.post_concern_message(public.concerns,uuid,text,uuid,uuid[],uuid[],jsonb)','execute')
    or has_function_privilege('authenticated','edra_private.notify_concern_links(uuid,uuid)','execute') then
    raise exception 'Concern records check failed: grants';
  end if;
end $$;

-- Fixtures ------------------------------------------------------------------------------------------
insert into auth.users(id) select id from cr_ids where name in ('owner','admin','member','outsider');
insert into public.academies(id,name,slug,icon,subject,created_by) values
 (pg_temp.id('academy'),'Records fixture','concern-rec-'||pg_temp.id('academy'),'school','Math',pg_temp.id('owner')),
 (pg_temp.id('other'),'Other records','concern-rec-'||pg_temp.id('other'),'school','Math',pg_temp.id('outsider'));
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
 (pg_temp.id('academy'),pg_temp.id('owner'),'owner',pg_temp.id('owner')),
 (pg_temp.id('academy'),pg_temp.id('admin'),'admin',pg_temp.id('owner')),
 (pg_temp.id('academy'),pg_temp.id('member'),'instructor',pg_temp.id('owner')),
 (pg_temp.id('other'),pg_temp.id('outsider'),'owner',pg_temp.id('outsider'));
insert into cr_ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.id('academy');
insert into cr_ids(name,id) select 'other-year',id from public.academic_years where academy_id=pg_temp.id('other');
insert into cr_ids(name,id) select 'room',id from public.concerns where academy_id=pg_temp.id('academy') and staff_room;
-- An academy has one open year; records live in the year created with it.
update cr_ids set id=pg_temp.id('year') where name='content-year';
insert into public.academy_levels(academy_id,level_id,sort_order) values
 (pg_temp.id('academy'),'preparatory-3',9),(pg_temp.id('other'),'preparatory-3',9);
insert into public.groups(id,academy_id,academic_year_id,level_id,name) values
 (pg_temp.id('g1'),pg_temp.id('academy'),pg_temp.id('content-year'),'preparatory-3','Physics B'),
 (pg_temp.id('g-other'),pg_temp.id('other'),pg_temp.id('other-year'),'preparatory-3','Foreign group');

select pg_temp.act('owner');
set local role authenticated;
select set_config('test.r1', id::text, true) from public.create_student_record(pg_temp.id('academy'),pg_temp.id('content-year'),'Amal','01012340001','01112223333','preparatory-3',null,null,'in_person');
select public.create_content_lesson(pg_temp.id('academy'),pg_temp.id('content-year'),'preparatory-3',null,pg_temp.id('lesson'),'Forces');
select public.create_assignment(pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('a1'),
  '{"title":"Homework 3","instructions":"","due_at":null,"audience":"level","level_id":"preparatory-3","parts":[{"title":"A","kind":"file_upload","questions":[{"max_score":"10"}]}]}');
select public.create_exam(pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('x1'),'{"title":"Midterm","instructions":"","parts":[]}');
reset role;
select pg_temp.act('outsider');
set local role authenticated;
select set_config('test.r_other', id::text, true) from public.create_student_record(pg_temp.id('other'),pg_temp.id('other-year'),'Foreign student','01012340009','01112223333','preparatory-3',null,null,'in_person');
reset role;
-- Student references use the academy student profile; the annual record is where they open.
update cr_ids set id = (select academy_student_profile_id from public.annual_student_records where id = current_setting('test.r1')::uuid) where name = 'r1';
update cr_ids set id = (select academy_student_profile_id from public.annual_student_records where id = current_setting('test.r_other')::uuid) where name = 'r-other';

-- Picker --------------------------------------------------------------------------------------------
select pg_temp.act('member');
set local role authenticated;
select pg_temp.expect_error(format('select public.concern_link_candidates(%s,null,''student'','''')', pg_temp.q('academy')), 'forbidden');
select pg_temp.expect_error(format('select public.concern_record_search(%s,null,'''',0)', pg_temp.q('academy')), 'forbidden');
reset role;
select pg_temp.act('outsider');
set local role authenticated;
select pg_temp.expect_error(format('select public.concern_link_candidates(%s,null,''student'','''')', pg_temp.q('academy')), 'forbidden');
select pg_temp.expect_error(format('select public.concern_record_search(%s,null,'''',0)', pg_temp.q('academy')), 'forbidden');
reset role;
select pg_temp.act('admin');
set local role authenticated;
insert into cr_vals select 'students', public.concern_link_candidates(pg_temp.id('academy'), null, 'student', 'am');
select pg_temp.check(jsonb_array_length(pg_temp.val('students')) = 1
  and pg_temp.val('students')->0->>'id' = pg_temp.id('r1')::text and pg_temp.val('students')->0->>'label' = 'Amal'
  and pg_temp.val('students')->0->>'destination' = current_setting('test.r1')
  and not pg_temp.val('students')->0 ? 'student_phone', 'creation picker finds academy students by profile, opening their record, without contacts');
select pg_temp.check(public.concern_link_candidates(pg_temp.id('academy'), null, 'student', 'Foreign') = '[]'::jsonb, 'other academies are never candidates');
insert into cr_vals select 'assessments', public.concern_link_candidates(pg_temp.id('academy'), null, 'assessment', '');
select pg_temp.check((select array_agg(e->>'kind' order by e->>'kind') from jsonb_array_elements(pg_temp.val('assessments')) e) = array['assignment','exam']
  and (select bool_and(e->>'assessment' = e->>'kind') from jsonb_array_elements(pg_temp.val('assessments')) e), 'assessment searches assignments and exams together');
select pg_temp.check(public.concern_link_candidates(pg_temp.id('academy'), null, 'group', '%') = '[]'::jsonb, 'search patterns are literal');
select pg_temp.expect_error(format('select public.concern_link_candidates(%s,null,''quiz'','''')', pg_temp.q('academy')), 'validation');
select pg_temp.expect_error(format('select public.concern_link_candidates(%s,null,''assignment'','''')', pg_temp.q('academy')), 'validation');

select pg_temp.expect_error(format('select public.concern_link_candidates(%s,null,''submission'','''')', pg_temp.q('academy')), 'validation');
select pg_temp.expect_error(format('select public.concern_link_candidates(%s,null,''result'','''')', pg_temp.q('academy')), 'validation');
insert into cr_vals select 'universal', public.concern_record_search(pg_temp.id('academy'), null, '', 0);
select pg_temp.check(pg_temp.val('universal')->'items' @> '[{"kind":"student","label":"Amal"},{"kind":"exam","label":"Midterm"},{"kind":"assignment"}]'::jsonb, 'one search across record types');
select pg_temp.check((select count(*) = 2 from jsonb_array_elements(pg_temp.val('universal')->'items') e
  where e->>'kind' in ('content_lesson','assignment') and e->>'level' = (select name from public.global_levels where id = 'preparatory-3')),
  'search returns the lesson and assessment level');
select pg_temp.check((select e->>'level' is null from jsonb_array_elements(pg_temp.val('universal')->'items') e where e->>'kind' = 'exam'),
  'untargeted exam has no invented level');
select pg_temp.check(public.concern_record_search(pg_temp.id('academy'), null, '', 1)->'items' = ((pg_temp.val('universal')->'items') - 0), 'stable offset');
select pg_temp.check(public.concern_record_search(pg_temp.id('academy'), null, 'Foreign', 0)->'items' = '[]'::jsonb, 'scope to one academy');
select pg_temp.check(public.concern_record_search(pg_temp.id('academy'), null, 'aMaL', 0)->'items'->0->>'id' = pg_temp.id('r1')::text, 'case insensitive student lookup');

-- Creation with concern records ---------------------------------------------------------------------
select pg_temp.expect_error(format('select public.create_concern_with_records(%s,%s,%s,''T'',''Hi'',''{}'',false,''{}'',%L)',
  pg_temp.q('academy'), pg_temp.q('retry'), pg_temp.q('m8'), jsonb_build_array(pg_temp.ref('group','g-other'))), 'record_unavailable');
select pg_temp.check(not exists (select 1 from public.concerns where id = pg_temp.id('retry')), 'a refused record rolls back the creation');
insert into cr_vals select 'created', public.create_concern_with_records(pg_temp.id('academy'), pg_temp.id('thread'), pg_temp.id('m1'),
  'Amal''s progress', 'Opening', array[pg_temp.id('member')], false, '{}', jsonb_build_array(pg_temp.ref('student','r1'), pg_temp.ref('content_lesson','lesson')));
select pg_temp.check((select array_agg(e->>'label' order by o) from jsonb_array_elements(public.concern_links(pg_temp.id('academy'), pg_temp.id('thread'))) with ordinality x(e, o))
  = array['Amal','Forces'], 'creation links its records in order');
select pg_temp.check((select count(*) = 2 from jsonb_array_elements(public.concern_links(pg_temp.id('academy'), pg_temp.id('thread'))) e
  where e->>'level' = (select name from public.global_levels where id = 'preparatory-3')), 'strip shows student and lesson levels');
select pg_temp.check(pg_temp.val('created')->'message'->'records' = '[]'::jsonb, 'the opening message has no message records');
-- A retried creation returns the original and never re-adds or changes records.
select public.create_concern_with_records(pg_temp.id('academy'), pg_temp.id('thread'), pg_temp.id('m1'),
  'Amal''s progress', 'Opening', array[pg_temp.id('member')], false, '{}', jsonb_build_array(pg_temp.ref('group','g1')));
select pg_temp.check(jsonb_array_length(public.concern_links(pg_temp.id('academy'), pg_temp.id('thread'))) = 2, 'retried creation changes no records');
select pg_temp.check((select count(*) from public.concern_events where concern_id = pg_temp.id('thread') and kind = 'record_linked') = 2, 'creation records history');

-- Concern settings authority ------------------------------------------------------------------------
reset role;
select pg_temp.act('member');
set local role authenticated;
select pg_temp.check(jsonb_array_length(public.concern_links(pg_temp.id('academy'), pg_temp.id('thread'))) = 2, 'participants read concern records');
select pg_temp.expect_error(format('select public.update_concern_links(%s,%s,%L,''[]'')', pg_temp.q('academy'), pg_temp.q('thread'), jsonb_build_array(pg_temp.ref('group','g1'))), 'not_permitted');
select pg_temp.expect_error(format('select public.link_concern_entity(%s,%s,''group'',%s)', pg_temp.q('academy'), pg_temp.q('thread'), pg_temp.q('g1')), 'not_permitted');
reset role;
select pg_temp.act('owner');
set local role authenticated;
-- Management that is not a participant has no access at all.
select pg_temp.expect_error(format('select public.concern_links(%s,%s)', pg_temp.q('academy'), pg_temp.q('thread')), 'forbidden');
select pg_temp.expect_error(format('select public.update_concern_links(%s,%s,%L,''[]'')', pg_temp.q('academy'), pg_temp.q('thread'), jsonb_build_array(pg_temp.ref('group','g1'))), 'forbidden');
reset role;
select pg_temp.act('outsider');
set local role authenticated;
select pg_temp.expect_error(format('select public.concern_links(%s,%s)', pg_temp.q('academy'), pg_temp.q('thread')), 'forbidden');
reset role;

select pg_temp.act('admin');
set local role authenticated;
select pg_temp.expect_error(format('select public.update_concern_links(%s,%s,%L,''[]'')', pg_temp.q('academy'), pg_temp.q('thread'), jsonb_build_array(pg_temp.ref('student','r-other'))), 'record_unavailable');
select pg_temp.expect_error(format('select public.update_concern_links(%s,%s,%L,''[]'')', pg_temp.q('academy'), pg_temp.q('thread'), '[{"kind":"quiz","id":"00000000-0000-4000-8000-000000000000"}]'), 'validation');
select pg_temp.expect_error(format('select public.update_concern_links(%s,%s,%L,''[]'')', pg_temp.q('academy'), pg_temp.q('thread'), '[{"kind":"group","id":"not-a-uuid"}]'), 'validation');
select pg_temp.expect_error(format('select public.update_concern_links(%s,%s,%L,''[]'')', pg_temp.q('academy'), pg_temp.q('thread'), '{"kind":"group"}'), 'validation');
insert into cr_vals select 'updated', public.update_concern_links(pg_temp.id('academy'), pg_temp.id('thread'),
  jsonb_build_array(pg_temp.ref('group','g1'), pg_temp.ref('assignment','a1'), pg_temp.ref('student','r1')), jsonb_build_array(pg_temp.ref('content_lesson','lesson')));
select pg_temp.check((select array_agg(e->>'kind' order by o) from jsonb_array_elements(pg_temp.val('updated')) with ordinality x(e, o))
  = array['student','group','assignment'], 'settings remove then add, keeping existing records once');
select pg_temp.check((select count(*) from public.concern_events where concern_id = pg_temp.id('thread') and kind = 'record_linked') = 4
  and (select count(*) from public.concern_events where concern_id = pg_temp.id('thread') and kind = 'record_unlinked') = 1, 'each change is one history event');
-- An identical retry changes nothing.
select public.update_concern_links(pg_temp.id('academy'), pg_temp.id('thread'),
  jsonb_build_array(pg_temp.ref('group','g1'), pg_temp.ref('assignment','a1')), jsonb_build_array(pg_temp.ref('content_lesson','lesson')));
select pg_temp.check((select count(*) from public.concern_events where concern_id = pg_temp.id('thread') and kind in ('record_linked','record_unlinked')) = 5, 'retries record nothing');
insert into cr_vals select 'history', public.concern_history(pg_temp.id('academy'), pg_temp.id('thread'));
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.val('history')) e
  where e->>'kind' = 'record_unlinked' and e->'record'->>'label' = 'Forces' and e->>'actorId' = pg_temp.id('admin')::text), 'history names the live record and actor');
select pg_temp.check(public.concern_detail(pg_temp.id('academy'), pg_temp.id('thread'))->>'version' = '1', 'record changes do not move the lifecycle version');

-- Message records -----------------------------------------------------------------------------------
reset role;
select pg_temp.act('member');
set local role authenticated;
select pg_temp.expect_error(format('select public.send_concern_message(%s,%s,%s,null,null,''{}'',''{}'',%L)', pg_temp.q('academy'), pg_temp.q('thread'), pg_temp.q('m2'),
  jsonb_build_array(pg_temp.ref('group','g-other'))), 'record_unavailable');
select pg_temp.expect_error(format('select public.send_concern_message(%s,%s,%s,null,null,''{}'',''{}'',%L)', pg_temp.q('academy'), pg_temp.q('thread'), pg_temp.q('m2'),
  jsonb_build_array(pg_temp.ref('group','g1'), pg_temp.ref('group','g1'))), 'validation');
select pg_temp.expect_error(format('select public.send_concern_message(%s,%s,%s,null,null,''{}'',''{}'',%L)', pg_temp.q('academy'), pg_temp.q('thread'), pg_temp.q('m2'),
  (select jsonb_agg(jsonb_build_object('kind','group','id',gen_random_uuid())) from generate_series(1, 11))), 'validation');
select pg_temp.expect_error(format('select public.send_concern_message(%s,%s,%s,null,null,''{}'',''{}'',''[]'')', pg_temp.q('academy'), pg_temp.q('thread'), pg_temp.q('m2')), 'validation');
select pg_temp.check(not exists (select 1 from public.concern_messages where id = pg_temp.id('m2')), 'refused sends leave nothing');
insert into cr_vals select 'only', public.send_concern_message(pg_temp.id('academy'), pg_temp.id('thread'), pg_temp.id('m2'), null, null, '{}', '{}',
  jsonb_build_array(pg_temp.ref('exam','x1'), pg_temp.ref('student','r1')));
select pg_temp.check(pg_temp.val('only')->>'body' is null and pg_temp.val('only')->>'deletedAt' is null
  and (select array_agg(e->>'label' order by o) from jsonb_array_elements(pg_temp.val('only')->'records') with ordinality x(e, o)) = array['Midterm','Amal']
  and pg_temp.val('only')->'records'->0->>'assessment' = 'exam', 'a records-only message keeps its order and resolves each record');
select pg_temp.check((select detail->>'records' from public.concern_events where subject_id = pg_temp.id('m2') and kind = 'message_sent') = '2'
  and not exists (select 1 from public.concern_events e where e.subject_id = pg_temp.id('m2') and e.detail::text like '%Midterm%'), 'the send event counts records without content');
select pg_temp.check(public.send_concern_message(pg_temp.id('academy'), pg_temp.id('thread'), pg_temp.id('m2'), null, null, '{}', '{}',
  jsonb_build_array(pg_temp.ref('group','g1')))->'records' = pg_temp.val('only')->'records', 'a retry returns the original records');
insert into cr_vals select 'mixed', public.send_concern_message(pg_temp.id('academy'), pg_temp.id('thread'), pg_temp.id('m3'), 'See these', pg_temp.id('m2'), '{}', '{}',
  jsonb_build_array(pg_temp.ref('group','g1')));
select pg_temp.check(pg_temp.val('mixed')->>'body' = 'See these' and pg_temp.val('mixed')->'records'->0->>'label' = 'Physics B'
  and pg_temp.val('mixed')->'replyTo'->'media' = '{"count":0,"voice":false,"seconds":null,"records":2}'::jsonb, 'text with records, and quotes summarise records');
-- Edits keep records; a records-only message may clear its text.
select public.edit_concern_message(pg_temp.id('academy'), pg_temp.id('thread'), pg_temp.id('m2'), 'Added text', '{}');
select pg_temp.check(jsonb_array_length(public.edit_concern_message(pg_temp.id('academy'), pg_temp.id('thread'), pg_temp.id('m2'), null, '{}')->'records') = 2, 'edits keep records');
-- Deletion removes records from every view.
insert into cr_vals select 'deleted', public.delete_concern_message(pg_temp.id('academy'), pg_temp.id('thread'), pg_temp.id('m3'));
reset role;
select pg_temp.check(pg_temp.val('deleted')->'records' = '[]'::jsonb and edra_private.concern_media_summary(pg_temp.id('m3')) is null, 'deleted messages show no records');

-- Live projection -----------------------------------------------------------------------------------
update public.groups set name = 'Physics B (evening)' where id = pg_temp.id('g1');
select pg_temp.act('member');
set local role authenticated;
select pg_temp.check((select e->>'label' from jsonb_array_elements(public.concern_links(pg_temp.id('academy'), pg_temp.id('thread'))) e where e->>'kind' = 'group')
  = 'Physics B (evening)', 'records show current names');
reset role;
delete from public.groups where id = pg_temp.id('g1');
select pg_temp.act('member');
set local role authenticated;
select pg_temp.check((select e from jsonb_array_elements(public.concern_links(pg_temp.id('academy'), pg_temp.id('thread'))) e where e->>'kind' = 'group')
  = jsonb_build_object('kind','group','id',pg_temp.id('g1'),'label',null), 'a removed record is unavailable and says nothing else');
reset role;
-- Readers who are not active members of the academy learn nothing, even through the private projection.
select pg_temp.act('outsider');
select pg_temp.check(edra_private.concern_record(pg_temp.id('academy'), 'student', pg_temp.id('r1')) is null, 'non-members get no projection');
select pg_temp.act('member');
select pg_temp.check(edra_private.concern_record(pg_temp.id('academy'), 'student', pg_temp.id('r-other')) is null, 'records resolve only in their own academy');

-- Staff room and private chats ----------------------------------------------------------------------
set local role authenticated;
select pg_temp.check(jsonb_array_length(public.send_concern_message(pg_temp.id('academy'), pg_temp.id('room'), pg_temp.id('m4'), null, null, '{}', '{}',
  jsonb_build_array(pg_temp.ref('assignment','a1')))->'records') = 1, 'the Staff room takes message records');
insert into cr_vals select 'direct', public.start_direct_concern(pg_temp.id('academy'), pg_temp.id('direct'), pg_temp.id('d1'), pg_temp.id('admin'), 'Hi', '{}');
select pg_temp.check(public.send_concern_message(pg_temp.id('academy'), (pg_temp.val('direct')->>'concernId')::uuid, pg_temp.id('d2'), null, null, '{}', '{}',
  jsonb_build_array(pg_temp.ref('student','r1')))->'records'->0->>'label' = 'Amal', 'private chats take message records');
reset role;
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.expect_error(format('select public.update_concern_links(%s,%s,%L,''[]'')', pg_temp.q('academy'), pg_temp.q('room'), jsonb_build_array(pg_temp.ref('assignment','a1'))), 'not_permitted');
select pg_temp.check(public.concern_links(pg_temp.id('academy'), pg_temp.id('room')) = '[]'::jsonb, 'the Staff room has no concern records');
reset role;
select pg_temp.act('admin');
set local role authenticated;
select pg_temp.expect_error(format('select public.update_concern_links(%s,%L,%L,''[]'')', pg_temp.q('academy'), pg_temp.val('direct')->>'concernId', jsonb_build_array(pg_temp.ref('student','r1'))), 'not_permitted');

-- Settled concerns are read-only -------------------------------------------------------------------
select public.settle_concern(pg_temp.id('academy'), pg_temp.id('thread'), 'Resolved', 1, pg_temp.id('settle'));
select pg_temp.expect_error(format('select public.update_concern_links(%s,%s,''[]'',%L)', pg_temp.q('academy'), pg_temp.q('thread'), jsonb_build_array(pg_temp.ref('student','r1'))), 'concern_settled');
select pg_temp.expect_error(format('select public.send_concern_message(%s,%s,%s,null,null,''{}'',''{}'',%L)', pg_temp.q('academy'), pg_temp.q('thread'), pg_temp.q('m5'),
  jsonb_build_array(pg_temp.ref('student','r1'))), 'concern_settled');
select pg_temp.check(jsonb_array_length(public.concern_links(pg_temp.id('academy'), pg_temp.id('thread'))) = 3, 'settled concerns keep their records readable');
reset role;

-- A configured group audience may span several levels.
insert into cr_ids(name) values ('g2'),('g3'),('uniform'),('mixed');
insert into public.academy_levels(academy_id,level_id,sort_order) values (pg_temp.id('academy'),'preparatory-2',8);
insert into public.groups(id,academy_id,academic_year_id,level_id,name) values
 (pg_temp.id('g2'),pg_temp.id('academy'),pg_temp.id('content-year'),'preparatory-2','Physics C'),
 (pg_temp.id('g3'),pg_temp.id('academy'),pg_temp.id('content-year'),'preparatory-3','Physics D');
select pg_temp.act('owner');
set local role authenticated;
select public.create_exam(pg_temp.id('academy'),pg_temp.id('content-year'),pg_temp.id('uniform'),
  jsonb_build_object('title','Single audience','audience','groups','group_ids',jsonb_build_array(pg_temp.id('g3')),'parts','[]'::jsonb));
select public.create_exam(pg_temp.id('academy'),pg_temp.id('content-year'),pg_temp.id('mixed'),
  jsonb_build_object('title','Mixed audience','audience','groups','group_ids',jsonb_build_array(pg_temp.id('g3'),pg_temp.id('g2')),'parts','[]'::jsonb));
select pg_temp.check(public.concern_record_search(pg_temp.id('academy'),null,'Single audience',0)->'items'->0->>'level'
  = (select name from public.global_levels where id = 'preparatory-3'), 'group audience resolves a shared level');
select pg_temp.check((select e->>'level' is null and e->>'info' is null
  from jsonb_array_elements(public.concern_record_search(pg_temp.id('academy'),null,'Mixed audience',0)->'items') e
  where e->>'id' = pg_temp.id('mixed')::text), 'mixed audience omits the level');
reset role;

rollback;
