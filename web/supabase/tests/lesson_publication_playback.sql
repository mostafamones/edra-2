-- Upcoming first publications and required lesson order (20261212140000_lesson_publication_playback.sql):
-- Upcoming reuses the worker's saved candidate, scheduler authority and readiness without writing; it is
-- bounded to the next seven days, first publications and the caller's audience. Explanation playback,
-- including direct authorization and progress, waits for earlier required lessons through nested
-- sections; optional reviews and finished lessons do not wait. Finished needs saved 90% of a known
-- duration, and required order refuses videos that can never be measured. Disposable GitHub Actions database only;
-- all fixtures roll back.
begin;

create function public.edra_test_start_fixture_year() returns trigger language plpgsql as $fixture$
begin
  new.student_learning_started_at := coalesce(new.student_learning_started_at, now());
  new.student_learning_start_source := coalesce(new.student_learning_start_source, 'legacy');
  return new;
end $fixture$;
create trigger edra_test_fixture_year_started before insert on public.academic_years
for each row execute function public.edra_test_start_fixture_year();
do $$ begin
  if (select count(*) from edra_db_test.target)<>1 or not exists(select 1 from edra_db_test.target where name like 'edra-db-check-%') then raise exception 'Isolated Edra test target required'; end if;
end $$;

create temporary table ids(name text primary key,id uuid not null default gen_random_uuid());
insert into ids(name) values('owner'),('admin'),('admin-b'),('student'),('second'),('wrong-level'),('outsider'),('academy'),('other-academy'),('sci'),('ordered'),('nested');
grant select on ids to authenticated;
create temporary table sessions(name text primary key,id uuid not null);
grant select,insert on sessions to authenticated;
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.ids where name=label $$;
create function pg_temp.act(label text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims','',true);
  perform set_config('edra.verified_session','',true);
  perform set_config('request.jwt.claim.sub',coalesce(pg_temp.id(label)::text,''),true);
end $$;
create function pg_temp.check(ok boolean,label text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'Lesson publication playback assertion: %',label; end if; end $$;
create function pg_temp.fails(statement text,expected text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then
    if position(expected in sqlerrm)>0 then return; end if;
    raise exception 'Expected %, received %',expected,sqlerrm;
  end;
  raise exception 'Expected % but operation succeeded',expected;
end $$;
create function pg_temp.lesson(label text) returns public.content_lessons language sql as $$ select * from public.content_lessons where id=pg_temp.id(label) $$;
create function pg_temp.sched(label text) returns public.content_publication_schedules language sql as $$
  select * from public.content_publication_schedules where lesson_id=pg_temp.id(label)
$$;
create function pg_temp.doc(label text,title text) returns jsonb language sql as $$
  select jsonb_build_object('title',title,'description','','accessDays',7,'items',jsonb_build_array(
    jsonb_build_object('id',pg_temp.id('video-'||label),'kind','explanation','title','Explanation','assetId',pg_temp.id('video-'||label)),
    jsonb_build_object('id',pg_temp.id('note-'||label),'kind','document','title','Notes','assetId',pg_temp.id('note-'||label))))
$$;
-- A saved lesson with a ready 100-second video and a document, optionally published as revision 1.
create function pg_temp.make_lesson(label text,publish boolean,track text default null) returns void language plpgsql as $$
begin
  insert into pg_temp.ids(name) values(label),('video-'||label),('note-'||label) on conflict do nothing;
  perform pg_temp.act('owner');
  perform public.create_content_lesson(pg_temp.id('academy'),pg_temp.id('year'),'secondary-1',pg_temp.id(track),pg_temp.id(label),'Lesson '||label);
  insert into public.content_assets(id,academy_id,lesson_id,created_by,kind,name,mime_type,status,playback_id,duration_seconds)
    values(pg_temp.id('video-'||label),pg_temp.id('academy'),pg_temp.id(label),pg_temp.id('owner'),'video','Video','video/mp4','ready','test-playback',100);
  insert into public.content_assets(id,academy_id,lesson_id,created_by,kind,name,mime_type,status,storage_path)
    values(pg_temp.id('note-'||label),pg_temp.id('academy'),pg_temp.id(label),pg_temp.id('owner'),'document','Notes','application/pdf','ready',
      pg_temp.id('academy')||'/'||pg_temp.id(label)||'/'||pg_temp.id('note-'||label));
  perform public.save_content_lesson(pg_temp.id('academy'),pg_temp.id(label),1,pg_temp.doc(label,'Lesson '||label));
  if publish then perform public.change_content_lesson(pg_temp.id('academy'),pg_temp.id(label),2,'publish'); end if;
end $$;
-- Schedules (or reschedules) as the given manager; with no saved version, scheduling saves the draft.
create function pg_temp.schedule(label text,at_time timestamptz,manager text default 'owner') returns void language plpgsql as $$
begin
  perform pg_temp.act(manager);
  perform public.schedule_content_publication(pg_temp.id('academy'),pg_temp.id(label),at_time,coalesce((pg_temp.sched(label)).generation,0));
end $$;
create function pg_temp.upcoming(label text,caller text default 'student') returns jsonb language plpgsql as $$
begin perform pg_temp.act(caller); return edra_private.upcoming_lesson(pg_temp.id('academy'),pg_temp.id(label)); end $$;
create function pg_temp.blocker(label text,record text default 'record-student') returns jsonb language sql as $$
  select edra_private.lesson_order_blocker(pg_temp.id('academy'),pg_temp.id(label),pg_temp.id(record))
$$;
create function pg_temp.names(label text) returns jsonb language sql as $$
  select jsonb_build_object('lessonId',pg_temp.id(label),'title','Lesson '||label)
$$;
-- Rows written to the publication and attachment tables in this transaction so far.
create function pg_temp.writes() returns bigint language sql as $$
  select sum(n_tup_ins+n_tup_upd+n_tup_del)::bigint from pg_stat_xact_user_tables where schemaname='public' and relname in
    ('content_lessons','content_assessments','content_revisions','content_publication_candidates','content_publication_schedules','content_publication_events','content_drafts')
$$;

-- Read-only surface: twins hold no locks or writes, and nothing new is callable by clients.
do $$ declare f text; begin
  foreach f in array array['edra_private.lesson_assessment_check(uuid,text,uuid)','edra_private.lesson_requirements_check(uuid,jsonb)',
    'edra_private.lesson_document_check(uuid,jsonb,boolean)','edra_private.lesson_publication_check(uuid,uuid)','edra_private.upcoming_lesson(uuid,uuid)',
    'edra_private.lesson_watched(uuid,uuid)','edra_private.lesson_order_blocker(uuid,uuid,uuid)','edra_private.lesson_order_blockers(uuid,uuid,uuid,uuid)',
    'edra_private.lesson_unmeasurable(jsonb)','edra_private.lesson_order_required(uuid)','edra_private.lesson_order_measurable(uuid)'] loop
    if has_function_privilege('anon',f,'execute') or has_function_privilege('authenticated',f,'execute') then raise exception 'Lesson publication playback assertion: % grants',f; end if;
    if pg_get_functiondef(f::regprocedure) ~* '(for[[:space:]]+(update|share|no key|key share)|pg_advisory|offering_gate|insert into|delete from|update public)' then
      raise exception 'Lesson publication playback assertion: % locks or writes',f; end if;
  end loop;
  if position('lesson_publication_check' in pg_get_functiondef('edra_private.execute_content_publication(uuid,integer)'::regprocedure))=0 then
    raise exception 'Lesson publication playback assertion: the worker shares the readiness check'; end if;
end $$;

-- Fixtures: academy A offers Secondary 1 (with a Science track) and Secondary 2; academy B is separate.
insert into auth.users(id) select id from ids where name in ('owner','admin','admin-b','student','second','wrong-level','outsider');
insert into public.academies(id,name,slug,icon,subject,created_by) values
  (pg_temp.id('academy'),'Playback tests','playback-'||pg_temp.id('academy'),'school','Math',pg_temp.id('owner')),
  (pg_temp.id('other-academy'),'Other playback','playback-b-'||pg_temp.id('other-academy'),'school','Math',pg_temp.id('outsider'));
insert into ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.id('academy');
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
  (pg_temp.id('academy'),pg_temp.id('owner'),'owner',pg_temp.id('owner')),
  (pg_temp.id('academy'),pg_temp.id('admin'),'admin',pg_temp.id('owner')),
  (pg_temp.id('academy'),pg_temp.id('admin-b'),'admin',pg_temp.id('owner')),
  (pg_temp.id('other-academy'),pg_temp.id('outsider'),'owner',pg_temp.id('outsider'));
insert into public.academy_levels(academy_id,level_id,sort_order) values(pg_temp.id('academy'),'secondary-1',0),(pg_temp.id('academy'),'secondary-2',1);
select pg_temp.act('owner');
insert into ids(name,id) select 'record-'||label,(public.create_student_record(pg_temp.id('academy'),pg_temp.id('year'),'Playback '||label,'0108818000'||n,'01188189999',level,null,null,'online_only')).id
  from (values('student',1,'secondary-1'),('second',2,'secondary-1'),('wrong-level',3,'secondary-2')) v(label,n,level);
update public.academy_student_profiles profile set user_id=pg_temp.id(substr(ids.name,8)),linked_at=now()
  from public.annual_student_records r join ids on ids.id=r.id and ids.name in ('record-student','record-second','record-wrong-level')
  where profile.id=r.academy_student_profile_id;
insert into public.academy_tracks(id,academy_id,level_id,name,sort_order) values(pg_temp.id('sci'),pg_temp.id('academy'),'secondary-1','Science',0);

-- Upcoming ----------------------------------------------------------------------------------------------
select pg_temp.make_lesson('soon',false);
select pg_temp.schedule('soon',clock_timestamp()+interval '2 days');
select pg_temp.check(pg_temp.upcoming('soon')=jsonb_build_object('title','Lesson soon','scheduledFor',(pg_temp.sched('soon')).scheduled_for),
  'a ready first publication due within seven days is upcoming with only its title and time');
create temporary table write_marker as select pg_temp.writes() as n;
select pg_temp.upcoming('soon'),pg_temp.upcoming('soon','wrong-level'),pg_temp.upcoming('soon','outsider');
select pg_temp.check(pg_temp.writes()=(select n from write_marker),'evaluating Upcoming writes nothing');

select pg_temp.check(pg_temp.upcoming('soon','wrong-level') is null,'another grade does not see it');
select pg_temp.check(pg_temp.upcoming('soon','outsider') is null,'a non-student does not see it');
select pg_temp.check(edra_private.upcoming_lesson(pg_temp.id('other-academy'),pg_temp.id('soon')) is null,'another academy cannot name the lesson');
select pg_temp.make_lesson('track-soon',false,'sci');
select pg_temp.schedule('track-soon',clock_timestamp()+interval '1 day');
select pg_temp.check(pg_temp.upcoming('track-soon') is null,'a track program is hidden from a student outside that track');
alter table public.academic_years disable trigger academic_years_learning_start;
update public.academic_years set student_learning_started_at=null,student_learning_start_source=null where id=pg_temp.id('year');
select pg_temp.check(pg_temp.upcoming('soon') is null,'nothing is upcoming before student learning starts');
update public.academic_years set student_learning_started_at=now(),student_learning_start_source='legacy' where id=pg_temp.id('year');
alter table public.academic_years enable trigger academic_years_learning_start;

-- Date bounds: future only, within seven days.
select pg_temp.schedule('soon',clock_timestamp()+interval '8 days');
select pg_temp.check(pg_temp.upcoming('soon') is null,'beyond seven days is not upcoming');
select pg_temp.schedule('soon',clock_timestamp()+interval '6 days 23 hours');
select pg_temp.check(pg_temp.upcoming('soon') is not null,'just inside seven days is upcoming');
update public.content_publication_schedules set scheduled_for=clock_timestamp()-interval '1 minute' where lesson_id=pg_temp.id('soon');
select pg_temp.check(pg_temp.upcoming('soon') is null,'an overdue schedule is hidden');
select pg_temp.schedule('soon',clock_timestamp()+interval '1 day');

-- Scheduler authority is live and moves with rescheduling.
select pg_temp.make_lesson('authority',false);
select pg_temp.schedule('authority',clock_timestamp()+interval '1 day','admin');
select pg_temp.check(pg_temp.upcoming('authority') is not null,'a manager''s schedule is upcoming');
update public.academy_memberships set role='instructor' where academy_id=pg_temp.id('academy') and user_id=pg_temp.id('admin');
select pg_temp.check(pg_temp.upcoming('authority') is null,'a demoted scheduler hides it');
update public.academy_memberships set role='admin' where academy_id=pg_temp.id('academy') and user_id=pg_temp.id('admin');
select pg_temp.check(pg_temp.upcoming('authority') is not null,'restored authority shows it again');
update public.academy_memberships set suspended_at=now() where academy_id=pg_temp.id('academy') and user_id=pg_temp.id('admin');
select pg_temp.check(pg_temp.upcoming('authority') is null,'a suspended scheduler hides it');
select pg_temp.schedule('authority',clock_timestamp()+interval '2 days','admin-b');
select pg_temp.check(pg_temp.upcoming('authority') is not null,'rescheduling transfers authority to the rescheduling manager');

-- The latest saved candidate decides, not the working draft or an older version.
select pg_temp.act('owner');
select public.save_content_lesson(pg_temp.id('academy'),pg_temp.id('soon'),(pg_temp.lesson('soon')).version,pg_temp.doc('soon','Working title'));
select pg_temp.check(pg_temp.upcoming('soon')->>'title'='Lesson soon','an unsaved working draft does not change Upcoming');
select public.save_content_draft_version(pg_temp.id('academy'),pg_temp.id('soon'),(pg_temp.lesson('soon')).version);
select pg_temp.check(pg_temp.upcoming('soon')->>'title'='Working title','the latest saved version is what Upcoming shows');
insert into ids(name) values('processing');
insert into public.content_assets(id,academy_id,lesson_id,created_by,kind,name,mime_type,status)
  values(pg_temp.id('processing'),pg_temp.id('academy'),pg_temp.id('authority'),pg_temp.id('owner'),'video','Processing','video/mp4','processing');
select pg_temp.act('owner');
select public.save_content_lesson(pg_temp.id('academy'),pg_temp.id('authority'),(pg_temp.lesson('authority')).version,
  pg_temp.doc('authority','Unready')||jsonb_build_object('items',pg_temp.doc('authority','Unready')->'items'||jsonb_build_array(
    jsonb_build_object('id',pg_temp.id('processing'),'kind','explanation','title','Processing','assetId',pg_temp.id('processing')))));
select public.save_content_draft_version(pg_temp.id('academy'),pg_temp.id('authority'),(pg_temp.lesson('authority')).version);
select pg_temp.check(pg_temp.upcoming('authority') is null,'a latest version with an unready asset is hidden');

-- Updates, cancelled, stopped and archived schedules are never upcoming.
select pg_temp.make_lesson('update',true);
select pg_temp.act('owner');
select public.save_content_lesson(pg_temp.id('academy'),pg_temp.id('update'),(pg_temp.lesson('update')).version,pg_temp.doc('update','Next edition'));
select pg_temp.schedule('update',clock_timestamp()+interval '1 day');
select pg_temp.check(pg_temp.upcoming('update') is null,'a scheduled update of a live lesson is not upcoming');
select pg_temp.make_lesson('cancelled',false);
select pg_temp.schedule('cancelled',clock_timestamp()+interval '1 day');
select public.cancel_content_publication(pg_temp.id('academy'),pg_temp.id('cancelled'),(pg_temp.sched('cancelled')).generation);
select pg_temp.check(pg_temp.upcoming('cancelled') is null,'a cancelled schedule is hidden');
select pg_temp.make_lesson('archived',false);
select pg_temp.schedule('archived',clock_timestamp()+interval '1 day');
select pg_temp.act('owner');
select public.change_content_lesson(pg_temp.id('academy'),pg_temp.id('archived'),(pg_temp.lesson('archived')).version,'archive');
select pg_temp.check((pg_temp.sched('archived')).state='stopped' and pg_temp.upcoming('archived') is null,'archiving stops the schedule and hides it');
select pg_temp.make_lesson('unscheduled',false);
select pg_temp.check(pg_temp.upcoming('unscheduled') is null,'an unscheduled draft is hidden');

-- The worker agrees: what Upcoming hid stops with the shared reason, what it showed publishes.
update public.content_publication_schedules set scheduled_for=clock_timestamp()-interval '1 second',next_attempt_at=clock_timestamp()-interval '1 second'
  where lesson_id in (pg_temp.id('soon'),pg_temp.id('authority')) and state='pending';
update public.content_publication_schedules set next_attempt_at=clock_timestamp()+interval '1 day'
  where lesson_id not in (pg_temp.id('soon'),pg_temp.id('authority')) and state='pending';
select edra_private.run_content_publications(25);
select pg_temp.check((pg_temp.sched('authority')).state='stopped' and (pg_temp.sched('authority')).reason='assets_not_ready','the worker stops the hidden unready version with the same reason');
select pg_temp.check((pg_temp.sched('soon')).state='published' and (pg_temp.lesson('soon')).published_revision=1
  and (select document->>'title' from public.content_revisions where lesson_id=pg_temp.id('soon') and revision=1)='Working title','the worker publishes the upcoming candidate');
select pg_temp.check(pg_temp.upcoming('soon') is null,'a published lesson is no longer upcoming');

-- Required lesson order ------------------------------------------------------------------------------------
-- Program tree: ordered[hidden, a, review, nested[b], c], free. hidden stays an unpublished draft.
select pg_temp.make_lesson('a',true);
select pg_temp.make_lesson('review',true);
select pg_temp.make_lesson('b',true);
select pg_temp.make_lesson('c',true);
select pg_temp.make_lesson('free',true);
select pg_temp.make_lesson('hidden',false);
insert into ids(name,id) values('program',(pg_temp.lesson('a')).program_id);
select pg_temp.act('owner');
create function pg_temp.rev() returns integer language sql as $$
  select (public.get_content_curriculum(pg_temp.id('academy'),pg_temp.id('program'))->>'revision')::integer
$$;
select public.create_curriculum_section(pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),pg_temp.id('ordered'),'Ordered',null,0);
select public.move_curriculum_item(pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),'lesson',pg_temp.id('a'),pg_temp.id('ordered'),null);
select public.move_curriculum_item(pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),'lesson',pg_temp.id('review'),pg_temp.id('ordered'),null);
select public.create_curriculum_section(pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),pg_temp.id('nested'),'Nested',pg_temp.id('ordered'),null);
select public.move_curriculum_item(pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),'lesson',pg_temp.id('b'),pg_temp.id('nested'),null);
select public.move_curriculum_item(pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),'lesson',pg_temp.id('c'),pg_temp.id('ordered'),null);
select public.move_curriculum_item(pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),'lesson',pg_temp.id('hidden'),pg_temp.id('ordered'),0);
update public.content_curriculum_sections set require_lesson_order=true where id=pg_temp.id('ordered');
update public.content_curriculum_placements set optional_review=true where lesson_id=pg_temp.id('review');
select public.issue_content_access(pg_temp.id('academy'),pg_temp.id(l),pg_temp.id('record-student'),gen_random_uuid()) from unnest(array['a','review','b','c','free']) l;
select public.issue_content_access(pg_temp.id('academy'),pg_temp.id('c'),pg_temp.id('record-second'),gen_random_uuid());

select pg_temp.check(pg_temp.blocker('a') is null,'an unpublished earlier lesson neither blocks nor is named');
select pg_temp.check(pg_temp.blocker('b')=pg_temp.names('a'),'the earlier required lesson blocks through a nested section');
select pg_temp.check(pg_temp.blocker('c')=pg_temp.names('a'),'the first unfinished required lesson is the blocker');
select pg_temp.check(pg_temp.blocker('review') is null,'an optional review does not wait');
select pg_temp.check(pg_temp.blocker('free') is null,'a lesson outside ordered sections does not wait');
select pg_temp.check(edra_private.lesson_order_blocker(pg_temp.id('other-academy'),pg_temp.id('b'),pg_temp.id('record-student')) is null,'another academy cannot read the order');
set local role authenticated;
select pg_temp.act('student');
select pg_temp.check((select jsonb_object_agg(l->>'id',l->'blocker') from jsonb_array_elements(public.list_my_lesson_curriculum(pg_temp.id('academy'),'all')->'lessons') l)
  @> jsonb_build_object(pg_temp.id('b'),pg_temp.names('a'),pg_temp.id('c'),pg_temp.names('a'),pg_temp.id('review'),null,pg_temp.id('free'),null,pg_temp.id('a'),null),
  'the student list carries the same blockers from one pass per program');
reset role;

-- Playback authorization, including direct entry and progress, enforces the order; documents do not wait.
set local role authenticated;
select pg_temp.act('student');
select pg_temp.fails(format('select public.authorize_content_material(%L,%L,%L)',pg_temp.id('academy'),pg_temp.id('b'),pg_temp.id('video-b')),'lesson_order_required');
select pg_temp.fails(format('select public.authorize_content_material_before_assignments(%L,%L,%L)',pg_temp.id('academy'),pg_temp.id('b'),pg_temp.id('video-b')),'lesson_order_required');
select pg_temp.fails(format('select public.start_my_content_progress(%L,%L,%L)',pg_temp.id('academy'),pg_temp.id('b'),pg_temp.id('video-b')),'lesson_order_required');
select pg_temp.check(public.authorize_content_material(pg_temp.id('academy'),pg_temp.id('b'),pg_temp.id('note-b'))->>'kind'='document','documents are not ordered');
select pg_temp.check(public.authorize_content_material(pg_temp.id('academy'),pg_temp.id('review'),pg_temp.id('video-review'))->>'kind'='video','an optional review plays');
-- 89% is not finished; 90% unique coverage is.
insert into sessions(name,id) values('a',(public.start_my_content_progress(pg_temp.id('academy'),pg_temp.id('a'),pg_temp.id('video-a'))->>'sessionId')::uuid);
select public.save_my_content_progress(pg_temp.id('academy'),pg_temp.id('a'),(select id from sessions where name='a'),1,89,'[[0,89]]');
reset role;
select pg_temp.check(pg_temp.blocker('b')=pg_temp.names('a'),'89% watched still blocks');
set local role authenticated;
select pg_temp.act('student');
select public.save_my_content_progress(pg_temp.id('academy'),pg_temp.id('a'),(select id from sessions where name='a'),2,90,'[[0,89],[89,90]]');
reset role;
select pg_temp.check(pg_temp.blocker('b') is null and pg_temp.blocker('c')=pg_temp.names('b'),'90% unique coverage finishes the lesson');
select pg_temp.check(pg_temp.blocker('c','record-second')=pg_temp.names('a'),'an unacquired earlier lesson still blocks and is named');
set local role authenticated;
select pg_temp.act('student');
do $$ declare session_id uuid; begin
  session_id:=(public.start_my_content_progress(pg_temp.id('academy'),pg_temp.id('b'),pg_temp.id('video-b'))->>'sessionId')::uuid;
  perform public.save_my_content_progress(pg_temp.id('academy'),pg_temp.id('b'),session_id,1,100,'[[0,100]]');
end $$;
insert into sessions(name,id) values('c',(public.start_my_content_progress(pg_temp.id('academy'),pg_temp.id('c'),pg_temp.id('video-c'))->>'sessionId')::uuid);
reset role;
select pg_temp.check(pg_temp.blocker('c') is null,'an unwatched optional review does not block what follows');

-- A newly published earlier lesson blocks unfinished lessons, including a progress save already under way,
-- while finished lessons stay replayable.
select pg_temp.act('owner');
select public.change_content_lesson(pg_temp.id('academy'),pg_temp.id('hidden'),(pg_temp.lesson('hidden')).version,'publish');
select public.issue_content_access(pg_temp.id('academy'),pg_temp.id('hidden'),pg_temp.id('record-student'),gen_random_uuid());
select pg_temp.check(pg_temp.blocker('c')=pg_temp.names('hidden'),'a newly published earlier lesson blocks an unfinished one');
select pg_temp.check(pg_temp.blocker('a') is null and pg_temp.blocker('b') is null,'finished lessons stay replayable');
set local role authenticated;
select pg_temp.act('student');
select pg_temp.check(public.authorize_content_material(pg_temp.id('academy'),pg_temp.id('a'),pg_temp.id('video-a'))->>'kind'='video','a finished lesson replays');
select pg_temp.fails(format('select public.save_my_content_progress(%L,%L,%L,1,10,%L::jsonb)',pg_temp.id('academy'),pg_temp.id('c'),(select id from sessions where name='c'),'[[0,10]]'),'lesson_order_required');
reset role;

-- Archiving the earlier lesson removes it from the order; turning the order off releases everything.
select pg_temp.act('owner');
select public.change_content_lesson(pg_temp.id('academy'),pg_temp.id('hidden'),(pg_temp.lesson('hidden')).version,'archive');
select pg_temp.check(pg_temp.blocker('c') is null,'an archived earlier lesson neither blocks nor is named');
select public.change_content_lesson(pg_temp.id('academy'),pg_temp.id('hidden'),(pg_temp.lesson('hidden')).version,'restore');
select pg_temp.check(pg_temp.blocker('c') is null,'a restored, unpublished earlier lesson neither blocks nor is named');
select pg_temp.check(pg_temp.blocker('c','record-second')=pg_temp.names('a'),'the second student still waits for the first required lesson');
update public.content_curriculum_sections set require_lesson_order=false where id=pg_temp.id('ordered');
select pg_temp.check(pg_temp.blocker('c','record-second') is null,'advisory order does not block');

-- Finished needs saved coverage of a known duration; a release without explanation videos is finished.
select pg_temp.check(edra_private.lesson_watched(pg_temp.id('a'),pg_temp.id('record-student')),'a watched lesson is finished');
update public.content_assets set duration_seconds=null,provider_asset_id='mux-a' where id=pg_temp.id('video-a');
select pg_temp.check(not edra_private.lesson_watched(pg_temp.id('a'),pg_temp.id('record-student')),'an unknown duration is never silently finished');
update public.content_assets set duration_seconds=100 where id=pg_temp.id('video-a');
update public.content_revisions set document=document||jsonb_build_object('items',jsonb_build_array(document->'items'->1)) where lesson_id=pg_temp.id('free');
select pg_temp.check(edra_private.lesson_watched(pg_temp.id('free'),pg_temp.id('record-second')),'a release without explanation videos is finished');

-- Required order never covers a video whose 90% cannot be measured: a provider asset still resolves its
-- duration at playback start, a YouTube video without a length does not.
update public.content_assets set duration_seconds=null,provider_asset_id='mux-c' where id=pg_temp.id('video-c');
update public.content_assets set duration_seconds=null,playback_id=null,youtube_id='abcdefghijk' where id=pg_temp.id('video-b');
select pg_temp.act('owner');
select pg_temp.fails(format('select public.update_curriculum_section(%L,%L,%s,%L,null,true)',pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),pg_temp.id('ordered')),'lesson_order_unmeasurable');
select public.set_curriculum_optional_review(pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),pg_temp.id('b'),true);
select public.update_curriculum_section(pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),pg_temp.id('ordered'),null,true);
select pg_temp.check(pg_temp.blocker('c','record-second')=pg_temp.names('a'),'order turns on once the unmeasurable lesson is an optional review');
select pg_temp.fails(format('select public.set_curriculum_optional_review(%L,%L,%s,%L,false)',pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),pg_temp.id('b')),'lesson_order_unmeasurable');
-- Publishing a required lesson with such a video fails, and Upcoming/the worker share the check; outside
-- required order it publishes as before, and it cannot then move under the order.
update public.content_assets set duration_seconds=null,playback_id=null,youtube_id='bcdefghijkl' where id=pg_temp.id('video-hidden');
select public.save_content_lesson(pg_temp.id('academy'),pg_temp.id('hidden'),(pg_temp.lesson('hidden')).version,pg_temp.doc('hidden','Hidden edition'));
select public.save_content_draft_version(pg_temp.id('academy'),pg_temp.id('hidden'),(pg_temp.lesson('hidden')).version);
select pg_temp.fails(format('select edra_private.lesson_publication_check(%L,%L)',pg_temp.id('hidden'),pg_temp.id('owner')),'lesson_order_unmeasurable');
select pg_temp.fails(format('select public.change_content_lesson(%L,%L,%s,''publish'')',pg_temp.id('academy'),pg_temp.id('hidden'),(pg_temp.lesson('hidden')).version),'lesson_order_unmeasurable');
select public.move_curriculum_item(pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),'lesson',pg_temp.id('hidden'),null,null);
select public.change_content_lesson(pg_temp.id('academy'),pg_temp.id('hidden'),(pg_temp.lesson('hidden')).version,'publish');
select pg_temp.check((pg_temp.lesson('hidden')).state='published','advisory placement publishes an unmeasurable video');
select pg_temp.fails(format('select public.move_curriculum_item(%L,%L,%s,''lesson'',%L,%L,null)',pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),pg_temp.id('hidden'),pg_temp.id('ordered')),'lesson_order_unmeasurable');
select pg_temp.check(pg_temp.blocker('c','record-second')=pg_temp.names('a'),'a refused change leaves the order as it was');

rollback;
select 'Lesson publication and playback order passed' as result;
