-- Parent reports and replacement attendance: grants; link create/copy/replace/revoke permissions;
-- public resolution per request; cross-academy and staff-role isolation; mandatory attendance rate from
-- finalized counted attendance (optional, Excused, Unknown, drafts and archived sessions excluded);
-- replacement recovery rules and immutability; latest announced results once each (archived
-- assessments included, missing work excluded, recorded zero counted); full-scope lesson completion;
-- online-only records; online suspension; student archival/restoration; year closure.
-- Only the disposable GitHub Actions database. Everything rolls back.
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
begin if ok is not true then raise exception 'Parent report check failed: %', label; end if; end $$;
create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected rejection: %', expected using errcode = 'XX001';
exception when sqlstate 'XX001' then raise;
  when others then if sqlerrm not like expected then raise exception 'Expected %, got %', expected, sqlerrm; end if;
end $$;

do $$ begin
  if not has_function_privilege('anon', 'public.get_parent_report(text)', 'execute')
    or not has_function_privilege('anon', 'public.get_parent_report_attendance(text,timestamptz,uuid)', 'execute')
    or has_function_privilege('anon', 'public.get_staff_parent_report(uuid,uuid)', 'execute')
    or has_function_privilege('anon', 'public.change_parent_report_link(uuid,uuid,text)', 'execute')
    or has_function_privilege('anon', 'public.get_parent_report_link(uuid,uuid)', 'execute')
    or has_function_privilege('anon', 'public.record_attendance_replacement(uuid,uuid,uuid,uuid,uuid[],uuid)', 'execute')
    or not has_function_privilege('authenticated', 'public.record_attendance_replacement(uuid,uuid,uuid,uuid,uuid[],uuid)', 'execute')
    or has_function_privilege('authenticated', 'edra_private.parent_report(public.annual_student_records)', 'execute')
    or has_function_privilege('anon', 'edra_private.parent_report_record(text)', 'execute')
    or has_table_privilege('authenticated', 'public.parent_report_links', 'select')
    or has_table_privilege('anon', 'public.parent_report_links', 'select')
    or has_table_privilege('authenticated', 'public.attendance_replacements', 'insert') then
    raise exception 'Parent report check failed: grants';
  end if;
end $$;

create temporary table ids(name text primary key, id uuid not null default gen_random_uuid());
insert into ids(name) values ('owner'),('admin'),('instructor'),('owner-b'),('academy'),('other'),('lesson1'),('lesson2'),('lesson-other'),
  ('a1'),('a2'),('a3'),('a4'),('e1');
grant select, insert on pg_temp.ids to authenticated;
grant select on pg_temp.ids to anon;
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.ids where name = label $$;
create function pg_temp.act(label text) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.id(label)::text, ''), true) $$;

insert into auth.users(id) select id from ids where name in ('owner','admin','instructor','owner-b');
insert into public.academies(id,name,slug,icon,subject,created_by) values
  (pg_temp.id('academy'),'Report fixture','report-'||pg_temp.id('academy'),'school','Math',pg_temp.id('owner')),
  (pg_temp.id('other'),'Other report fixture','report-'||pg_temp.id('other'),'school','Math',pg_temp.id('owner-b'));
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
  (pg_temp.id('academy'),pg_temp.id('owner'),'owner',pg_temp.id('owner')),
  (pg_temp.id('academy'),pg_temp.id('admin'),'admin',pg_temp.id('owner')),
  (pg_temp.id('academy'),pg_temp.id('instructor'),'instructor',pg_temp.id('owner')),
  (pg_temp.id('other'),pg_temp.id('owner-b'),'owner',pg_temp.id('owner-b'));
insert into ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.id('academy');
insert into ids(name,id) select 'other-year',id from public.academic_years where academy_id=pg_temp.id('other');
insert into public.academy_levels(academy_id,level_id,sort_order) values(pg_temp.id('academy'),'secondary-1',0),(pg_temp.id('other'),'secondary-1',0);

select pg_temp.act('owner');
insert into ids(name,id) select label,(public.create_student_record(pg_temp.id('academy'),pg_temp.id('year'),
  'Report '||label,'0108816000'||n,'01188169999','secondary-1',null,null,kind::public.student_participation_type)).id
  from (values('r1',1,'in_person'),('r2',2,'online_only'),('r3',3,'in_person')) v(label,n,kind);
select pg_temp.act('owner-b');
insert into ids(name,id) select 'rb',(public.create_student_record(pg_temp.id('other'),pg_temp.id('other-year'),
  'Report rb','01088169001','01188169999','secondary-1',null,null,'in_person')).id;

-- Two published lessons in the student's scope and one in another academy.
do $$ declare label text; asset uuid; academy uuid; year uuid; begin
  foreach label in array array['lesson1','lesson2','lesson-other'] loop
    academy := case when label = 'lesson-other' then pg_temp.id('other') else pg_temp.id('academy') end;
    year := case when label = 'lesson-other' then pg_temp.id('other-year') else pg_temp.id('year') end;
    perform set_config('request.jwt.claim.sub', case when label = 'lesson-other' then pg_temp.id('owner-b') else pg_temp.id('owner') end::text, true);
    perform public.create_content_lesson(academy,year,'secondary-1',null,pg_temp.id(label),label);
    asset := gen_random_uuid();
    insert into public.content_assets(id,academy_id,lesson_id,created_by,kind,name,mime_type,status,playback_id)
      values(asset,academy,pg_temp.id(label),pg_temp.id('owner'),'video','Video','video/mp4','ready','test-playback');
    perform public.save_content_lesson(academy,pg_temp.id(label),1,jsonb_build_object('title',label,'description','','accessDays',7,
      'items',jsonb_build_array(jsonb_build_object('id',asset,'kind','explanation','title','Video','assetId',asset))));
    perform public.change_content_lesson(academy,pg_temp.id(label),2,'publish');
  end loop;
end $$;
select pg_temp.act('owner');

-- Sessions: s1 mandatory (r1 Absent, r3 Present), s2 mandatory replacement (r1 Present), s3 optional
-- (r1 Absent: not counted), s4 mandatory with only a draft for r1, s5 archived mandatory (r1 Absent).
create function pg_temp.session(label text, mandatory boolean, lessons text[], marks jsonb, finalize boolean) returns uuid language plpgsql as $$
declare schedule uuid; sid uuid; begin
  schedule := public.create_schedule(pg_temp.id('academy'),pg_temp.id('year'),label,'recurring','level',null,'secondary-1',null,mandatory,null,
    '[{"weekday":1,"startsAt":"17:00","endsAt":"18:00"}]','[]');
  select session_id into sid from public.start_session(pg_temp.id('academy'),schedule,gen_random_uuid());
  if cardinality(lessons) > 0 then
    perform public.save_session_content(pg_temp.id('academy'),sid,0,
      (select jsonb_agg(jsonb_build_object('lessonId',pg_temp.id(u),'revision',1)) from unnest(lessons) u),gen_random_uuid());
  end if;
  perform public.apply_attendance_changes(pg_temp.id('academy'),sid,
    (select jsonb_agg(jsonb_build_object('annual_student_record_id',pg_temp.id(key),'expected_version',0,'status',value)) from jsonb_each_text(marks)),
    'bulk',gen_random_uuid());
  if finalize then
    perform public.publish_attendance(pg_temp.id('academy'),sid,(select revision from public.attendance_sheets where session_id=sid),gen_random_uuid());
  end if;
  perform public.end_session(pg_temp.id('academy'),sid);
  insert into pg_temp.ids(name,id) values(label,sid);
  return sid;
end $$;
set local role authenticated;
select pg_temp.session('s1', true, array['lesson1','lesson2'], '{"r1":"absent","r3":"present"}', true);
select pg_temp.session('s2', true, array['lesson1'], '{"r1":"present","r3":"excused"}', true);
select pg_temp.session('s3', false, array['lesson1'], '{"r1":"absent"}', true);
select pg_temp.session('s4', true, array['lesson1'], '{"r1":"present"}', false);
select pg_temp.session('s5', true, array[]::text[], '{"r1":"absent"}', true);
select public.archive_session(pg_temp.id('academy'),pg_temp.id('s5'),(select metadata_version from public.sessions where id=pg_temp.id('s5')),gen_random_uuid(),null);
reset role;

-- Results: a1 8/10, a2 a recorded zero, a3 missing (excluded), a4 archived 5/10 (included); e1 corrected 10/20 -> 15/20.
insert into public.assignments(id,academy_id,academic_year_id,title,audience,level_id,max_score,part_count,created_by,updated_by,state,archived_at,archived_by)
  select pg_temp.id(n),pg_temp.id('academy'),pg_temp.id('year'),'Assignment '||n,'level','secondary-1',10,1,pg_temp.id('owner'),pg_temp.id('owner'),
    case when n='a4' then 'archived' else 'active' end::public.assignment_state, case when n='a4' then now() end, case when n='a4' then pg_temp.id('owner') end
  from unnest(array['a1','a2','a3','a4']) n;
insert into public.assignment_recipients(assignment_id,annual_student_record_id,academy_id,academic_year_id,work_status,received_at,published_revision)
  select pg_temp.id(n),pg_temp.id('r1'),pg_temp.id('academy'),pg_temp.id('year'),
    case when n='a3' then 'missing' else 'submitted' end::public.assignment_work_status, case when n<>'a3' then now() end, 1
  from unnest(array['a1','a2','a3','a4']) n;
insert into public.assignment_result_publications(academy_id,academic_year_id,assignment_id,annual_student_record_id,revision,total,max_score,work_status,marks,feedback,content_hash,published_by,published_at)
  select pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id(n),pg_temp.id('r1'),1,t,10,
    case when n='a3' then 'missing' else 'submitted' end::public.assignment_work_status,'[]','','h'||n,pg_temp.id('owner'),now()-make_interval(days=>d)
  from (values('a1',8,4),('a2',0,3),('a3',0,2),('a4',5,1)) v(n,t,d);
insert into public.exams(id,academy_id,academic_year_id,title,audience,level_id,time_limit_minutes,max_score,question_count,created_by,updated_by)
  values(pg_temp.id('e1'),pg_temp.id('academy'),pg_temp.id('year'),'Exam e1','level','secondary-1',30,20,1,pg_temp.id('owner'),pg_temp.id('owner'));
insert into ids(name) values ('sub'),('pub1');
insert into public.exam_work(exam_id,annual_student_record_id,academy_id,academic_year_id)
  values(pg_temp.id('e1'),pg_temp.id('r1'),pg_temp.id('academy'),pg_temp.id('year'));
insert into public.exam_submissions(id,academy_id,academic_year_id,exam_id,annual_student_record_id,source,reason,submitted_at,processed_at,scoring_revision,confirmed_by)
  values(pg_temp.id('sub'),pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('e1'),pg_temp.id('r1'),'physical','physical',now()-interval '7 days',now()-interval '7 days',1,pg_temp.id('owner'));
update public.exam_work set accepted_source='physical', accepted_submission_id=pg_temp.id('sub'), published_revision=2
  where exam_id=pg_temp.id('e1') and annual_student_record_id=pg_temp.id('r1');
insert into public.exam_result_publications(id,academy_id,academic_year_id,exam_id,annual_student_record_id,revision,total,max_score,scoring_revision,items,feedback,content_hash,previous_publication_id,automatic,published_by,published_at)
  values(pg_temp.id('pub1'),pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('e1'),pg_temp.id('r1'),1,10,20,1,'[]','','x',null,false,pg_temp.id('owner'),now()-interval '6 days');
-- The correction is announced after everything else in this fixture.
insert into public.exam_result_publications(academy_id,academic_year_id,exam_id,annual_student_record_id,revision,total,max_score,scoring_revision,items,feedback,content_hash,previous_publication_id,automatic,published_by,published_at)
  values(pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('e1'),pg_temp.id('r1'),2,15,20,1,'[]','','y',pg_temp.id('pub1'),false,pg_temp.id('owner'),now()+interval '1 day');

-- Link management: managers only, within their academy.
select pg_temp.act('instructor');
set local role authenticated;
select pg_temp.expect_error($s$ select public.get_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1')) $s$, 'forbidden');
select pg_temp.expect_error($s$ select public.change_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1'),'create') $s$, 'forbidden');
-- Instructors preview through staff access.
select pg_temp.check(public.get_staff_parent_report(pg_temp.id('academy'),pg_temp.id('r1'))->'student'->>'name' = 'Report r1', 'instructor preview');
reset role;
select pg_temp.act('owner-b');
set local role authenticated;
select pg_temp.expect_error($s$ select public.get_staff_parent_report(pg_temp.id('academy'),pg_temp.id('r1')) $s$, 'forbidden');
select pg_temp.expect_error($s$ select public.get_staff_parent_report(pg_temp.id('other'),pg_temp.id('r1')) $s$, 'not_found');
select pg_temp.expect_error($s$ select public.change_parent_report_link(pg_temp.id('other'),pg_temp.id('r1'),'create') $s$, 'not_found');
select pg_temp.expect_error($s$ select public.get_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1')) $s$, 'forbidden');
select set_config('test.tb', public.get_parent_report_link(pg_temp.id('other'),pg_temp.id('rb'))#>>'{link,token}', true);
reset role;

-- Checked as the table owner: no API role can read parent_report_links.
select pg_temp.check((select count(*) from public.parent_report_links where annual_student_record_id = pg_temp.id('r1')) = 0, 'no link before first read');
select pg_temp.act('admin');
set local role authenticated;
select pg_temp.expect_error($s$ select public.change_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1'),'rename') $s$, 'validation');
-- Every record that can open a report always has a link: reading it creates it once.
select set_config('test.t1', public.get_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1'))#>>'{link,token}', true);
select pg_temp.check(current_setting('test.t1') <> '', 'link generated on read');
select pg_temp.check(public.get_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1'))#>>'{link,token}' = current_setting('test.t1'), 'managers recover the same link');
select pg_temp.check(public.change_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1'),'create')#>>'{link,token}' = current_setting('test.t1'), 'create is retry-safe');
select set_config('test.t2', public.get_parent_report_link(pg_temp.id('academy'),pg_temp.id('r2'))#>>'{link,token}', true);
reset role;

-- Replacement attendance.
select pg_temp.act('instructor');
set local role authenticated;
select pg_temp.check((select jsonb_agg(e->>'sessionId') from jsonb_array_elements(public.list_replacement_candidates(pg_temp.id('academy'),pg_temp.id('s2'),pg_temp.id('r1'))->'items') e)
  = jsonb_build_array(pg_temp.id('s1')::text), 'only finalized mandatory counted absences are candidates');
select pg_temp.expect_error($s$ select public.record_attendance_replacement(pg_temp.id('academy'),pg_temp.id('s2'),pg_temp.id('r1'),pg_temp.id('s1'),array[pg_temp.id('lesson2')],gen_random_uuid()) $s$, 'lessons_not_covered');
select pg_temp.expect_error($s$ select public.record_attendance_replacement(pg_temp.id('academy'),pg_temp.id('s4'),pg_temp.id('r1'),pg_temp.id('s1'),array[pg_temp.id('lesson1')],gen_random_uuid()) $s$, 'replacement_not_finalized');
select pg_temp.expect_error($s$ select public.record_attendance_replacement(pg_temp.id('academy'),pg_temp.id('s2'),pg_temp.id('r1'),pg_temp.id('s3'),array[pg_temp.id('lesson1')],gen_random_uuid()) $s$, 'original_not_absent');
select pg_temp.expect_error($s$ select public.record_attendance_replacement(pg_temp.id('academy'),pg_temp.id('s2'),pg_temp.id('r3'),pg_temp.id('s1'),array[pg_temp.id('lesson1')],gen_random_uuid()) $s$, 'replacement_not_finalized');
select pg_temp.expect_error($s$ select public.record_attendance_replacement(pg_temp.id('academy'),pg_temp.id('s5'),pg_temp.id('r1'),pg_temp.id('s1'),array[pg_temp.id('lesson1')],gen_random_uuid()) $s$, 'session_archived');
select set_config('test.key', gen_random_uuid()::text, true);
select pg_temp.check(public.record_attendance_replacement(pg_temp.id('academy'),pg_temp.id('s2'),pg_temp.id('r1'),pg_temp.id('s1'),array[pg_temp.id('lesson1')],current_setting('test.key')::uuid)
  #>> '{replacement,counted}' = 'true', 'recorded and counted');
select pg_temp.check(public.record_attendance_replacement(pg_temp.id('academy'),pg_temp.id('s2'),pg_temp.id('r1'),pg_temp.id('s1'),array[pg_temp.id('lesson1')],current_setting('test.key')::uuid)
  ->>'outcome' = 'recorded', 'retry replays');
select pg_temp.expect_error($s$ select public.record_attendance_replacement(pg_temp.id('academy'),pg_temp.id('s2'),pg_temp.id('r1'),pg_temp.id('s1'),array[pg_temp.id('lesson1'),pg_temp.id('lesson2')],current_setting('test.key')::uuid) $s$, 'idempotency_conflict');
select pg_temp.expect_error($s$ select public.record_attendance_replacement(pg_temp.id('academy'),pg_temp.id('s2'),pg_temp.id('r1'),pg_temp.id('s1'),array[pg_temp.id('lesson1')],gen_random_uuid()) $s$, 'already_recovered');
select pg_temp.check(jsonb_array_length(public.list_session_replacements(pg_temp.id('academy'),pg_temp.id('s2'))->'items') = 1, 'session lists its recovery');
reset role;
select pg_temp.act('owner-b');
set local role authenticated;
select pg_temp.expect_error($s$ select public.list_session_replacements(pg_temp.id('academy'),pg_temp.id('s2')) $s$, 'forbidden');
select pg_temp.expect_error($s$ select public.record_attendance_replacement(pg_temp.id('academy'),pg_temp.id('s2'),pg_temp.id('r1'),pg_temp.id('s1'),array[pg_temp.id('lesson1')],gen_random_uuid()) $s$, 'forbidden');
select pg_temp.check((select count(*) from public.attendance_replacements) = 0, 'RLS hides other academies');
reset role;
select pg_temp.expect_error($s$ update public.attendance_replacements set lesson_ids = array[pg_temp.id('lesson2')] $s$, 'validation');
select pg_temp.expect_error($s$ delete from public.attendance_replacements $s$, 'validation');

-- The public report, resolved from the link alone.
set local role anon;
select pg_temp.check(public.get_parent_report('not-a-token') is null, 'malformed token');
select pg_temp.check(public.get_parent_report(repeat('A', 43)) is null, 'unknown token');
do $$
declare r jsonb := public.get_parent_report(current_setting('test.t1'));
begin
  perform pg_temp.check(r->'student'->>'name' = 'Report r1' and r->'academy'->>'name' = 'Report fixture', 'header');
  -- Mandatory counted: s1 Absent, s2 Present; s3 optional, s4 draft and s5 archived are excluded.
  perform pg_temp.check((r->'attendance'->>'present')::int = 1 and (r->'attendance'->>'absent')::int = 1, 'counts');
  perform pg_temp.check((r->'attendance'->>'rate')::numeric = 50, 'rate unchanged by recovery');
  perform pg_temp.check((r->'attendance'->>'recoveries')::int = 1, 'recovery shown separately');
  perform pg_temp.check(exists (select 1 from jsonb_array_elements(r->'attendance'->'history') h where h->>'sessionId' = pg_temp.id('s1')::text and (h->>'recovered')::boolean and h->>'status' = 'absent'), 'original absence retained');
  perform pg_temp.check(not exists (select 1 from jsonb_array_elements(r->'attendance'->'history') h where h->>'sessionId' in (pg_temp.id('s4')::text, pg_temp.id('s5')::text)), 'no drafts or archived sessions');
  perform pg_temp.check(jsonb_array_length(r->'attendance'->'weeks') = 8, 'eight recent weeks');
  perform pg_temp.check((select count(*) from jsonb_array_elements(r->'results') x where x->>'type' = 'assignment') = 3, 'missing work excluded, archived included');
  perform pg_temp.check((select round(avg((x->>'percent')::numeric), 4) from jsonb_array_elements(r->'results') x where x->>'type' = 'assignment') = 43.3333, 'recorded zero counts');
  perform pg_temp.check((select count(*) from jsonb_array_elements(r->'results') x where x->>'type' = 'exam') = 1, 'one exam result once');
  perform pg_temp.check((select (x->>'score')::numeric = 15 and (x->>'corrected')::boolean and (x->>'previousScore')::numeric = 10
    from jsonb_array_elements(r->'results') x where x->>'type' = 'exam'), 'latest announced version');
  perform pg_temp.check(r->'latest'->0->>'kind' = 'result' and r->'latest'->0->>'id' = pg_temp.id('e1')::text, 'correction is the latest activity');
  perform pg_temp.check(exists (select 1 from jsonb_array_elements(r->'latest') x where x->>'kind' = 'recovery'), 'recovery in latest activity');
  perform pg_temp.check((r->'learning'->>'total')::int = 2 and (r->'learning'->>'completed')::int = 0, 'full eligible published scope');
  perform pg_temp.check(r::text not like '%Report r3%' and r::text not like '%feedback%' and r::text not like '%parent_phone%', 'no private or other-student fields');
end $$;
select pg_temp.check(jsonb_array_length(public.get_parent_report_attendance(current_setting('test.t1'), now() + interval '1 day', gen_random_uuid())->'items') = 3, 'older history pages');
select pg_temp.check(public.get_parent_report(current_setting('test.t2'))->'attendance' = 'null'::jsonb, 'online-only omits attendance');
select pg_temp.check(public.get_parent_report_attendance(current_setting('test.t2'), now(), gen_random_uuid()) is null, 'online-only has no history');
select pg_temp.check(public.get_parent_report(current_setting('test.tb'))->'student'->>'name' = 'Report rb', 'other academy link opens only its student');
reset role;

-- Online suspension leaves the report; archival blocks it; restoration reactivates the same link.
update public.academy_student_profiles p set access_suspended_at = now() from public.annual_student_records r where r.id = pg_temp.id('r1') and p.id = r.academy_student_profile_id;
select pg_temp.check(public.get_parent_report(current_setting('test.t1')) is not null, 'suspension keeps the report');
update public.annual_student_records set archived_at = now() where id = pg_temp.id('r1');
select pg_temp.check(public.get_parent_report(current_setting('test.t1')) is null, 'archived blocks');
select pg_temp.check(public.get_parent_report_attendance(current_setting('test.t1'), now(), gen_random_uuid()) is null, 'archived blocks history');
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.check((public.get_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1'))->>'available')::boolean = false
  and public.get_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1'))#>>'{link,token}' = current_setting('test.t1'), 'link retained but unavailable');
select pg_temp.expect_error($s$ select public.change_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1'),'replace') $s$, 'archived_record');
select pg_temp.check(public.get_staff_parent_report(pg_temp.id('academy'),pg_temp.id('r1')) is not null, 'staff still preview archived records');
reset role;
update public.annual_student_records set archived_at = null where id = pg_temp.id('r1');
select pg_temp.check(public.get_parent_report(current_setting('test.t1')) is not null, 'restoration reactivates the current link');

-- Replace and revoke close links immediately and permanently.
select pg_temp.act('owner');
set local role authenticated;
select set_config('test.t1b', public.change_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1'),'replace')#>>'{link,token}', true);
reset role;
select pg_temp.check(current_setting('test.t1b') <> current_setting('test.t1'), 'new token');
select pg_temp.check(public.get_parent_report(current_setting('test.t1')) is null, 'replaced link invalid');
select pg_temp.check(public.get_parent_report(current_setting('test.t1b')) is not null, 'new link valid');
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.check(public.change_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1'),'revoke')->'link' = 'null'::jsonb, 'revoked');
select set_config('test.t1c', public.get_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1'))#>>'{link,token}', true);
select pg_temp.check(current_setting('test.t1c') not in (current_setting('test.t1'), current_setting('test.t1b')), 'a revoked link is regenerated as a new one');
reset role;
select pg_temp.check(public.get_parent_report(current_setting('test.t1b')) is null and public.get_parent_report(current_setting('test.t1')) is null, 'closed links stay invalid');
select pg_temp.expect_error($s$ update public.parent_report_links set closed_at = null, closed_by = null, closed_reason = null where token = current_setting('test.t1') $s$, 'validation');
select pg_temp.expect_error($s$ delete from public.parent_report_links where token = current_setting('test.t1') $s$, 'validation');

-- Archiving the replacement session hides the recovery without touching history.
select pg_temp.act('owner');
set local role authenticated;
select public.archive_session(pg_temp.id('academy'),pg_temp.id('s2'),(select metadata_version from public.sessions where id=pg_temp.id('s2')),gen_random_uuid(),null);
reset role;
select pg_temp.check((public.get_parent_report(current_setting('test.t1c'))->'attendance'->>'recoveries')::int = 0, 'archived replacement not counted');
select pg_temp.check((public.get_parent_report(current_setting('test.t1c'))->'attendance'->>'rate')::numeric = 0, 'archived session excluded from rate');
select pg_temp.check((select count(*) from public.attendance_replacements) = 1, 'replacement history preserved');

-- Closing the year blocks the report; staff keep their preview.
update public.academic_years set closed_at = now() where id = pg_temp.id('year');
select pg_temp.check(public.get_parent_report(current_setting('test.t1c')) is null, 'closed year blocks');
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.check((public.get_staff_parent_report(pg_temp.id('academy'),pg_temp.id('r1'))->'year'->>'closed')::boolean, 'closed-year preview');
select pg_temp.expect_error($s$ select public.change_parent_report_link(pg_temp.id('academy'),pg_temp.id('r3'),'create') $s$, 'year_unavailable');
select pg_temp.check(public.get_parent_report_link(pg_temp.id('academy'),pg_temp.id('r3'))->'link' = 'null'::jsonb, 'closed years generate no link');
reset role;
select pg_temp.check(public.get_parent_report(current_setting('test.tb')) is not null, 'other academy unaffected');

rollback;
