-- Staff Student Progress and Online activity (20261213100000_student_progress.sql): exact finish evidence from
-- accepted saves (multi-video, retries, replays, stale saves, rename/reorder, replacement, undated history,
-- unmeasurable video), counted attendance joined to frozen taught lessons (mixed with viewing, partial
-- replacement, corrected and archived sessions), archived and out-of-placement history, paging and search
-- beyond 24 rows, actual expiry after extension and revocation, backlog counts larger than a page, placement
-- time, and unauthorized/cross-academy access. Disposable GitHub Actions database only; all fixtures roll back.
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

create temporary table sp_ids(name text primary key,id uuid not null default gen_random_uuid());
insert into sp_ids(name) values('owner'),('student'),('outsider'),('academy'),('other-academy');
grant select on sp_ids to authenticated;
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.sp_ids where name=label $$;
create function pg_temp.act(label text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims','',true);
  perform set_config('edra.verified_session','',true);
  perform set_config('request.jwt.claim.sub',coalesce(pg_temp.id(label)::text,''),true);
end $$;
create function pg_temp.check(ok boolean,label text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'Student progress assertion: %',label; end if; end $$;
create function pg_temp.fails(statement text,expected text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then
    if position(expected in sqlerrm)>0 then return; end if;
    raise exception 'Expected %, received %',expected,sqlerrm;
  end;
  raise exception 'Expected % but operation succeeded',expected;
end $$;
create function pg_temp.video(lesson text,label text,duration numeric default 100) returns uuid language plpgsql as $$
begin
  insert into pg_temp.sp_ids(name) values(label) on conflict do nothing;
  insert into public.content_assets(id,academy_id,lesson_id,created_by,kind,name,mime_type,status,playback_id,duration_seconds)
    values(pg_temp.id(label),pg_temp.id('academy'),pg_temp.id(lesson),pg_temp.id('owner'),'video','Video '||label,'video/mp4','ready','test-playback',duration);
  return pg_temp.id(label);
end $$;
create function pg_temp.doc(title text,videos text[]) returns jsonb language sql as $$
  select jsonb_build_object('title',title,'description','','accessDays',7,'items',
    (select jsonb_agg(jsonb_build_object('id',pg_temp.id(v),'kind','explanation','title','Video '||v,'assetId',pg_temp.id(v)) order by o) from unnest(videos) with ordinality u(v,o)))
$$;
-- A published lesson in the given level whose explanations are the named videos.
create function pg_temp.lesson(label text,videos text[],level text default 'secondary-1',duration numeric default 100) returns void language plpgsql as $$
declare v text;
begin
  insert into pg_temp.sp_ids(name) values(label) on conflict do nothing;
  perform pg_temp.act('owner');
  perform public.create_content_lesson(pg_temp.id('academy'),pg_temp.id('year'),level,null,pg_temp.id(label),'Lesson '||label);
  foreach v in array videos loop perform pg_temp.video(label,v,duration); end loop;
  perform public.save_content_lesson(pg_temp.id('academy'),pg_temp.id(label),1,pg_temp.doc('Lesson '||label,videos));
  perform public.change_content_lesson(pg_temp.id('academy'),pg_temp.id(label),2,'publish');
end $$;
create function pg_temp.republish(label text,document jsonb) returns void language plpgsql as $$
begin
  perform pg_temp.act('owner');
  perform public.publish_content_edits(pg_temp.id('academy'),pg_temp.id(label),(select version from public.content_lessons where id=pg_temp.id(label)),document);
end $$;
create temporary table sp_sessions(name text primary key,id uuid not null);
grant select,insert on sp_sessions to authenticated;
create function pg_temp.play(lesson text,video text) returns uuid language plpgsql as $$
begin
  perform pg_temp.act('student');
  return (public.start_my_content_progress(pg_temp.id('academy'),pg_temp.id(lesson),pg_temp.id(video))->>'sessionId')::uuid;
end $$;
create function pg_temp.save(lesson text,session uuid,sequence integer,upto numeric) returns jsonb language plpgsql as $$
begin
  perform pg_temp.act('student');
  return public.save_my_content_progress(pg_temp.id('academy'),pg_temp.id(lesson),session,sequence,upto,jsonb_build_array(jsonb_build_array(0,upto)));
end $$;
create function pg_temp.finishes(lesson text) returns bigint language sql as $$
  select count(*) from edra_private.content_lesson_finishes where annual_record_id=pg_temp.id('record') and lesson_id=pg_temp.id(lesson)
$$;
create function pg_temp.viewing(lesson text) returns jsonb language sql as $$
  select edra_private.staff_lesson_viewing(pg_temp.id(lesson),pg_temp.id('record'),edra_private.staff_lesson_document(pg_temp.id(lesson)))
$$;
-- The record's progress row for a lesson, searched by its unique title.
create function pg_temp.row(lesson text) returns jsonb language plpgsql as $$
begin
  perform pg_temp.act('owner');
  return (select x from jsonb_array_elements(public.staff_student_progress(pg_temp.id('academy'),pg_temp.id('record'),0,'Lesson '||lesson)->'lessons') x
    where x->>'id'=pg_temp.id(lesson)::text);
end $$;
create function pg_temp.session(label text,lessons text[]) returns uuid language plpgsql as $$
declare schedule uuid; sid uuid;
begin
  perform pg_temp.act('owner');
  schedule:=public.create_schedule(pg_temp.id('academy'),pg_temp.id('year'),'Progress '||label,'recurring','level',null,'secondary-1',null,true,null,
    '[{"weekday":1,"startsAt":"17:00","endsAt":"18:00"}]','[]');
  select session_id into sid from public.start_session(pg_temp.id('academy'),schedule,gen_random_uuid());
  perform public.save_session_content(pg_temp.id('academy'),sid,0,
    (select jsonb_agg(jsonb_build_object('lessonId',pg_temp.id(l),'revision',(select published_revision from public.content_lessons where id=pg_temp.id(l)))) from unnest(lessons) l),gen_random_uuid());
  insert into pg_temp.sp_sessions values(label,sid);
  return sid;
end $$;
create function pg_temp.mark(label text,status text) returns void language plpgsql as $$
declare sid uuid := (select id from pg_temp.sp_sessions where name=label); academy uuid := pg_temp.id('academy'); revision integer;
begin
  perform pg_temp.act('owner');
  perform public.apply_attendance_changes(pg_temp.id('academy'),sid,jsonb_build_array(jsonb_build_object('annual_student_record_id',pg_temp.id('record'),
    'expected_version',coalesce((select version from public.attendance_records where session_id=sid and annual_student_record_id=pg_temp.id('record')),0),'status',status)),'bulk',gen_random_uuid());
  select s.revision into revision from public.attendance_sheets s where s.session_id=sid;
  set local role authenticated;
  perform public.publish_attendance(academy,sid,revision,gen_random_uuid());
  reset role;
end $$;
create function pg_temp.events(lesson text) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('session',(select name from pg_temp.sp_sessions where id=(e->>'sessionId')::uuid),'status',e->>'status',
    'replacementFor',(select name from pg_temp.sp_sessions where id=(e->>'replacementFor')::uuid),'replacedBy',(select name from pg_temp.sp_sessions where id=(e->>'replacedBy')::uuid))
    order by (select name from pg_temp.sp_sessions where id=(e->>'sessionId')::uuid)),'[]')
  from jsonb_array_elements(pg_temp.row(lesson)->'attendance') e
$$;

-- Surface: nothing private is browser-callable or readable.
do $$ declare f text; begin
  foreach f in array array['edra_private.lesson_explanation_assets(jsonb)','edra_private.lesson_assets_watched(uuid,uuid,uuid[])',
    (select oid::regprocedure::text from pg_proc where proname='save_my_content_progress_before_finish'),'edra_private.staff_progress_record(uuid,uuid)',
    'edra_private.staff_progress_scope(public.annual_student_records)','edra_private.staff_lesson_viewing(uuid,uuid,jsonb)','edra_private.staff_lesson_document(uuid)'] loop
    if has_function_privilege('anon',f,'execute') or has_function_privilege('authenticated',f,'execute') then raise exception 'Student progress assertion: % grants',f; end if;
  end loop;
  foreach f in array array['public.staff_student_progress(uuid,uuid,integer,text)','public.staff_student_activity(uuid,uuid)',
    (select oid::regprocedure::text from pg_proc where proname='save_my_content_progress' and pronamespace='public'::regnamespace)] loop
    if has_function_privilege('anon',f,'execute') or not has_function_privilege('authenticated',f,'execute') then raise exception 'Student progress assertion: % privileges',f; end if;
  end loop;
  if (select count(*) from pg_proc where proname='save_my_content_progress' and pronamespace='public'::regnamespace)<>1
    or (select pg_get_function_arguments(oid) from pg_proc where proname='save_my_content_progress' and pronamespace='public'::regnamespace)
      <>(select pg_get_function_arguments(oid) from pg_proc where proname='save_my_content_progress_before_finish') then
    raise exception 'Student progress assertion: the save wrapper keeps the original arguments'; end if;
  if has_table_privilege('authenticated','edra_private.content_lesson_finishes','select') or has_table_privilege('authenticated','edra_private.student_placements','select') then
    raise exception 'Student progress assertion: private tables are readable'; end if;
end $$;

-- Fixtures: academy A with an in-person student who watches online; academy B is separate.
insert into auth.users(id) select id from sp_ids where name in ('owner','student','outsider');
insert into public.academies(id,name,slug,icon,subject,created_by) values
  (pg_temp.id('academy'),'Progress tests','progress-'||pg_temp.id('academy'),'school','Math',pg_temp.id('owner')),
  (pg_temp.id('other-academy'),'Other progress','progress-b-'||pg_temp.id('other-academy'),'school','Math',pg_temp.id('outsider'));
insert into sp_ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.id('academy');
insert into sp_ids(name,id) select 'other-year',id from public.academic_years where academy_id=pg_temp.id('other-academy');
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
  (pg_temp.id('academy'),pg_temp.id('owner'),'owner',pg_temp.id('owner')),
  (pg_temp.id('other-academy'),pg_temp.id('outsider'),'owner',pg_temp.id('outsider'));
insert into public.academy_levels(academy_id,level_id,sort_order) values(pg_temp.id('academy'),'secondary-1',0),(pg_temp.id('academy'),'secondary-2',1),
  (pg_temp.id('other-academy'),'secondary-1',0);
select pg_temp.act('owner');
insert into sp_ids(name,id) values('record',(public.create_student_record(pg_temp.id('academy'),pg_temp.id('year'),'Progress student','01088330001','01188339999','secondary-1',null,null,'in_person')).id);
insert into sp_ids(name,id) values('mover',(public.create_student_record(pg_temp.id('academy'),pg_temp.id('year'),'Progress mover','01088330002','01188339999','secondary-1',null,null,'online_only')).id);
update public.academy_student_profiles p set user_id=pg_temp.id('student'),linked_at=now()
  from public.annual_student_records r where r.id=pg_temp.id('record') and p.id=r.academy_student_profile_id;
select pg_temp.act('outsider');
insert into sp_ids(name,id) values('foreign',(public.create_student_record(pg_temp.id('other-academy'),pg_temp.id('other-year'),'Foreign student','01088330003','01188339999','secondary-1',null,null,'online_only')).id);

-- Placement time: creation, then each grade/track change.
select pg_temp.check((select placed_at from edra_private.student_placements where annual_record_id=pg_temp.id('mover'))=
  (select created_at from public.annual_student_records where id=pg_temp.id('mover')),'a new record is placed when created');
update public.annual_student_records set full_name='Progress mover renamed' where id=pg_temp.id('mover');
select pg_temp.check((select placed_at from edra_private.student_placements where annual_record_id=pg_temp.id('mover'))=
  (select created_at from public.annual_student_records where id=pg_temp.id('mover')),'other edits keep the placement time');
update public.annual_student_records set level_id='secondary-2' where id=pg_temp.id('mover');
select pg_temp.check((select placed_at from edra_private.student_placements where annual_record_id=pg_temp.id('mover'))>
  (select created_at from public.annual_student_records where id=pg_temp.id('mover')),'a grade change records a new placement time');

-- Lessons ------------------------------------------------------------------------------------------------
select pg_temp.lesson('two',array['two-a','two-b']);
select pg_temp.lesson('swap',array['swap-a']);
select pg_temp.lesson('taught',array['taught-a']);
select pg_temp.lesson('legacy',array['legacy-a']);
select pg_temp.lesson('nodur',array['nodur-a'],'secondary-1',null);
select pg_temp.lesson('other',array['other-a'],'secondary-2');
select pg_temp.lesson('bulk-'||n,array['bulk-v'||n]) from generate_series(1,30) n;
select pg_temp.act('owner');
select public.issue_content_access(pg_temp.id('academy'),pg_temp.id(l),pg_temp.id('record'),gen_random_uuid()) from unnest(array['two','swap','taught']) l;

-- Finish evidence -----------------------------------------------------------------------------------------
insert into sp_sessions values('two-a',pg_temp.play('two','two-a')),('two-b',pg_temp.play('two','two-b'));
select pg_temp.save('two',(select id from sp_sessions where name='two-a'),1,95);
select pg_temp.check(pg_temp.finishes('two')=0 and pg_temp.viewing('two')->>'status'='partial','one of two videos watched is not a finish');
select pg_temp.save('two',(select id from sp_sessions where name='two-b'),3,95);
select pg_temp.check(pg_temp.finishes('two')=1 and pg_temp.viewing('two')->>'status'='watched','the save completing every video finishes the lesson');
select pg_temp.check((select assets=(select array_agg(x order by x) from unnest(array[pg_temp.id('two-a'),pg_temp.id('two-b')]) x)
  from edra_private.content_lesson_finishes where lesson_id=pg_temp.id('two')),'the finish names the sorted explanation set');
create temporary table sp_first as select finished_at from edra_private.content_lesson_finishes where lesson_id=pg_temp.id('two');
select pg_temp.check(pg_temp.viewing('two')->>'finishedAt' is not null and (pg_temp.viewing('two')->>'finishedAt')::timestamptz=(select finished_at from sp_first),'viewing reports the finish');
select pg_temp.check((pg_temp.viewing('two')->>'firstOpenedAt')::timestamptz<=(select finished_at from sp_first),'the first open precedes the finish');
-- Retries, stale sequences and replays never move or add a finish.
select pg_temp.save('two',(select id from sp_sessions where name='two-b'),3,100);
select pg_temp.save('two',(select id from sp_sessions where name='two-b'),2,20);
select pg_temp.save('two',(select id from sp_sessions where name='two-a'),9,100);
insert into sp_sessions values('two-replay',pg_temp.play('two','two-a'));
select pg_temp.save('two',(select id from sp_sessions where name='two-replay'),1,100);
select pg_temp.check(pg_temp.finishes('two')=1 and (select finished_at from edra_private.content_lesson_finishes where lesson_id=pg_temp.id('two'))=(select finished_at from sp_first),
  'retries, stale saves and replays keep the first finish');
select pg_temp.fails('update edra_private.content_lesson_finishes set finished_at=now()','history_protected');

-- Renaming and reordering the same videos keeps the finish.
select pg_temp.republish('two',jsonb_build_object('title','Lesson two','description','','accessDays',7,'items',jsonb_build_array(
  jsonb_build_object('id',pg_temp.id('two-b'),'kind','explanation','title','Renamed B','assetId',pg_temp.id('two-b')),
  jsonb_build_object('id',pg_temp.id('two-a'),'kind','explanation','title','Renamed A','assetId',pg_temp.id('two-a')))));
select pg_temp.check(pg_temp.viewing('two')->>'status'='watched' and (pg_temp.viewing('two')->>'finishedAt')::timestamptz=(select finished_at from sp_first),'rename and reorder keep the finish');

-- Replacing material creates new work and keeps the earlier finish in history.
insert into sp_sessions values('swap-a',pg_temp.play('swap','swap-a'));
select pg_temp.save('swap',(select id from sp_sessions where name='swap-a'),1,100);
select pg_temp.check(pg_temp.finishes('swap')=1,'single video lesson finishes');
select pg_temp.act('owner');
select pg_temp.video('swap','swap-b');
select pg_temp.republish('swap',pg_temp.doc('Lesson swap',array['swap-b']));
select pg_temp.check(pg_temp.viewing('swap')->>'status'='partial' and pg_temp.viewing('swap')->>'finishedAt' is null
  and pg_temp.viewing('swap')->'finishes'->0->>'current'='false','replaced material is unwatched while the earlier finish stays in history');

-- Coverage completed before finish dates were kept: watched, no date, and a later replay cannot date it.
insert into edra_private.content_video_progress(annual_record_id,lesson_id,asset_id,watched)
  values(pg_temp.id('record'),pg_temp.id('legacy'),pg_temp.id('legacy-a'),'{[0,100)}');
select pg_temp.check(pg_temp.viewing('legacy')->>'status'='watched' and pg_temp.viewing('legacy')->>'finishedAt' is null,'older coverage is watched with an unknown date');
select pg_temp.act('owner');
select public.issue_content_access(pg_temp.id('academy'),pg_temp.id('legacy'),pg_temp.id('record'),gen_random_uuid());
insert into sp_sessions values('legacy-a',pg_temp.play('legacy','legacy-a'));
select pg_temp.save('legacy',(select id from sp_sessions where name='legacy-a'),1,100);
select pg_temp.check(pg_temp.finishes('legacy')=0,'a later progress update is never substituted for the missing finish');
select pg_temp.check(pg_temp.viewing('nodur')->>'status'='unavailable','an unmeasurable video makes viewing unavailable');

-- Attendance -----------------------------------------------------------------------------------------------
-- s1 taught two+taught (absent), s2 taught two+swap (present, replaces s1 for two only), s3 taught taught
-- (present, corrected to excused), s4 taught swap (present, then archived).
select pg_temp.session('s1',array['two','taught']); select pg_temp.mark('s1','absent');
select pg_temp.session('s2',array['two','swap']); select pg_temp.mark('s2','present');
select pg_temp.act('owner');
select public.record_attendance_replacement(pg_temp.id('academy'),(select id from sp_sessions where name='s2'),pg_temp.id('record'),
  (select id from sp_sessions where name='s1'),array[pg_temp.id('two')],gen_random_uuid());
select pg_temp.session('s3',array['taught']); select pg_temp.mark('s3','present'); select pg_temp.mark('s3','excused');
select pg_temp.session('s4',array['swap']); select pg_temp.mark('s4','present');
select pg_temp.act('owner');
select public.end_session(pg_temp.id('academy'),(select id from sp_sessions where name='s4'));
select public.archive_session(pg_temp.id('academy'),(select id from sp_sessions where name='s4'),
  (select metadata_version from public.sessions where id=(select id from sp_sessions where name='s4')),gen_random_uuid(),null);

select pg_temp.check(pg_temp.events('two')=jsonb_build_array(
  jsonb_build_object('session','s1','status','absent','replacementFor',null,'replacedBy','s2'),
  jsonb_build_object('session','s2','status','present','replacementFor','s1','replacedBy',null)),
  'mixed attendance keeps the absence and credits the official replacement for its named lesson');
select pg_temp.check(pg_temp.row('two')->'viewing'->>'status'='watched','attendance and viewing coexist on one row');
select pg_temp.check(pg_temp.events('taught')=jsonb_build_array(
  jsonb_build_object('session','s1','status','absent','replacementFor',null,'replacedBy',null),
  jsonb_build_object('session','s3','status','excused','replacementFor',null,'replacedBy',null)),
  'a partial replacement credits only named lessons, and corrections show the latest official value');
select pg_temp.check(pg_temp.events('swap')=jsonb_build_array(jsonb_build_object('session','s2','status','present','replacementFor',null,'replacedBy',null)),
  'archived sessions are excluded and an uncovered lesson is not credited');

-- History scope, paging and search --------------------------------------------------------------------------
insert into edra_private.content_video_progress(annual_record_id,lesson_id,asset_id,watched)
  values(pg_temp.id('record'),pg_temp.id('other'),pg_temp.id('other-a'),'{[0,10)}');
select pg_temp.act('owner');
select public.change_content_lesson(pg_temp.id('academy'),pg_temp.id('taught'),(select version from public.content_lessons where id=pg_temp.id('taught')),'archive');
select pg_temp.check(pg_temp.row('taught')->>'state'='archived' and pg_temp.row('taught')->>'inPlacement'='false','archived lessons with evidence stay in Progress');
select pg_temp.check(pg_temp.row('other')->>'inPlacement'='false' and pg_temp.row('other')->'viewing'->>'status'='partial','former-placement evidence stays in Progress');
select pg_temp.check(pg_temp.row('bulk-3')->'attendance'='[]' and pg_temp.row('bulk-3')->'viewing'->>'status'='none','a lesson without evidence has none');
do $$ declare page_a jsonb; page_b jsonb; ids uuid[]; begin
  perform pg_temp.act('owner');
  page_a:=public.staff_student_progress(pg_temp.id('academy'),pg_temp.id('record'),0,'');
  page_b:=public.staff_student_progress(pg_temp.id('academy'),pg_temp.id('record'),24,'');
  -- 30 bulk + two, swap, taught, legacy, nodur, other.
  perform pg_temp.check((page_a->>'total')::int=36 and jsonb_array_length(page_a->'lessons')=24 and jsonb_array_length(page_b->'lessons')=12,'pages of 24 cover the combined set');
  select array_agg(distinct (x->>'id')::uuid) into ids from (select jsonb_array_elements(page_a->'lessons') x union all select jsonb_array_elements(page_b->'lessons')) s;
  perform pg_temp.check(cardinality(ids)=36,'stable ordering never repeats or skips a lesson');
  perform pg_temp.check((public.staff_student_progress(pg_temp.id('academy'),pg_temp.id('record'),0,'LESSON BULK-1')->>'total')::int=11,'search spans every page');
  perform pg_temp.fails(format('select public.staff_student_progress(%L,%L,-1,%L)',pg_temp.id('academy'),pg_temp.id('record'),''),'validation');
end $$;

-- Online activity -------------------------------------------------------------------------------------------
-- ext: a grant extended before it expired shows only the actual later expiry. rev: revoked before expiry.
select pg_temp.lesson('ext',array['ext-a']); select pg_temp.lesson('rev',array['rev-a']);
insert into sp_ids(name) values('g1'),('g2'),('g3');
insert into public.content_access_accounts(academy_id,academic_year_id,annual_record_id,lesson_id)
  values(pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('record'),pg_temp.id('ext')),(pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('record'),pg_temp.id('rev'));
insert into public.content_access_grants(id,academy_id,academic_year_id,annual_record_id,lesson_id,kind,actor_id,issued_at,previous_grant_id,previous_expiry,starts_at,expires_at,duration_seconds) values
  (pg_temp.id('g1'),pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('record'),pg_temp.id('ext'),'staff',pg_temp.id('owner'),now()-interval '10 days',null,null,now()-interval '10 days',now()-interval '6 days',345600),
  (pg_temp.id('g2'),pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('record'),pg_temp.id('ext'),'staff_extension',pg_temp.id('owner'),now()-interval '7 days',pg_temp.id('g1'),now()-interval '6 days',now()-interval '6 days',now()-interval '2 days',345600),
  (pg_temp.id('g3'),pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('record'),pg_temp.id('rev'),'staff',pg_temp.id('owner'),now()-interval '5 days',null,null,now()-interval '5 days',now()+interval '5 days',864000);
update public.content_access_accounts set current_grant_id=pg_temp.id('g2') where lesson_id=pg_temp.id('ext');
update public.content_access_accounts set current_grant_id=pg_temp.id('g3') where lesson_id=pg_temp.id('rev');
insert into public.content_access_revocations(id,grant_id,actor_id,revoked_at,reason) values(gen_random_uuid(),pg_temp.id('g3'),pg_temp.id('owner'),now()-interval '1 day','Test');
do $$ declare result jsonb; ext jsonb; rev jsonb; begin
  perform pg_temp.act('owner');
  update public.content_curriculum_placements set optional_review=true where lesson_id=pg_temp.id('bulk-30');
  result:=public.staff_student_activity(pg_temp.id('academy'),pg_temp.id('record'));
  select x into ext from jsonb_array_elements(result->'lessons') x where x->>'id'=pg_temp.id('ext')::text;
  select x into rev from jsonb_array_elements(result->'lessons') x where x->>'id'=pg_temp.id('rev')::text;
  perform pg_temp.check(jsonb_array_length(ext->'expiries')=1 and (ext->'expiries'->>0)::timestamptz=(select expires_at from public.content_access_grants where id=pg_temp.id('g2')),
    'expiry after extension shows only the actual expiry');
  perform pg_temp.check(rev->'expiries'='[]' and jsonb_array_length(rev->'revocations')=1,'a revocation replaces the obsolete expiry');
  -- Backlog: 29 regular bulk (one optional review), swap (replaced material), ext, rev; not two/legacy (watched), nodur
  -- (unavailable), taught (archived), other (outside placement).
  perform pg_temp.check((result#>>'{backlog,total}')::int=32,'backlog counts every unfinished regular lesson beyond one page');
  perform pg_temp.check((result#>>'{backlog,locked}')::int=29 and (result#>>'{backlog,expired}')::int=1 and (result#>>'{backlog,revoked}')::int=1
    and (result#>>'{backlog,unavailable}')::int=1,'access restrictions are counted separately');
  perform pg_temp.check((select count(*) from jsonb_array_elements(result->'lessons') x where x->>'regular'='true' and x->>'state'='published'
    and x#>>'{viewing,status}' not in ('watched','unavailable'))=32 and result->>'truncated'='false','every backlog lesson is returned');
  perform pg_temp.check((select (x->>'enteredAt')::timestamptz from jsonb_array_elements(result->'lessons') x where x->>'id'=pg_temp.id('swap')::text)
    =(select max(published_at) from public.content_revisions where lesson_id=pg_temp.id('swap')),'replaced material enters the backlog at its publication');
  perform pg_temp.check((result->>'placedAt')::timestamptz=(select created_at from public.annual_student_records where id=pg_temp.id('record')),'activity reports the placement time');
end $$;

-- A staff extension is not a self-serve extension; the student's 48-hour extension after expiry is reported.
insert into sp_ids(name) values('g4');
insert into public.content_access_grants(id,academy_id,academic_year_id,annual_record_id,lesson_id,kind,actor_id,issued_at,previous_grant_id,previous_expiry,starts_at,expires_at,duration_seconds) values
  (pg_temp.id('g4'),pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('record'),pg_temp.id('ext'),'student_extension',pg_temp.id('student'),now()-interval '1 day',pg_temp.id('g2'),now()-interval '2 days',now()-interval '1 day',now()+interval '1 day',172800);
update public.content_access_accounts set current_grant_id=pg_temp.id('g4') where lesson_id=pg_temp.id('ext');
do $$ declare result jsonb; ext jsonb; rev jsonb; begin
  perform pg_temp.act('owner');
  result:=public.staff_student_activity(pg_temp.id('academy'),pg_temp.id('record'));
  select x into ext from jsonb_array_elements(result->'lessons') x where x->>'id'=pg_temp.id('ext')::text;
  select x into rev from jsonb_array_elements(result->'lessons') x where x->>'id'=pg_temp.id('rev')::text;
  perform pg_temp.check(jsonb_array_length(ext->'extensions')=1 and (ext->'extensions'->>0)::timestamptz=(select issued_at from public.content_access_grants where id=pg_temp.id('g4'))
    and rev->'extensions'='[]','only self-serve extensions are reported, at their issue time');
  perform pg_temp.check(jsonb_array_length(ext->'expiries')=1,'the expiry before a self-serve extension stays on the timeline');
end $$;

-- Authorization ---------------------------------------------------------------------------------------------
select pg_temp.act('outsider');
select pg_temp.fails(format('select public.staff_student_progress(%L,%L)',pg_temp.id('academy'),pg_temp.id('record')),'forbidden');
select pg_temp.fails(format('select public.staff_student_activity(%L,%L)',pg_temp.id('academy'),pg_temp.id('record')),'forbidden');
select pg_temp.fails(format('select public.staff_student_progress(%L,%L)',pg_temp.id('other-academy'),pg_temp.id('record')),'not_found');
select pg_temp.fails(format('select public.staff_student_activity(%L,%L)',pg_temp.id('other-academy'),pg_temp.id('record')),'not_found');
select pg_temp.act('owner');
select pg_temp.fails(format('select public.staff_student_progress(%L,%L)',pg_temp.id('academy'),pg_temp.id('foreign')),'not_found');
select pg_temp.act('student');
select pg_temp.fails(format('select public.staff_student_progress(%L,%L)',pg_temp.id('academy'),pg_temp.id('record')),'forbidden');
select pg_temp.act('anon');
select pg_temp.fails(format('select public.staff_student_activity(%L,%L)',pg_temp.id('academy'),pg_temp.id('record')),'forbidden');

rollback;
