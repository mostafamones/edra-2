-- Academy lesson fields (a flat catalog, one field per lesson): grants and RLS, manager-only catalog commands,
-- trimmed unique names, retries, retirement, the lesson's field validated at the database boundary (academy
-- ownership, retired fields), draft versus published values, saved versions, copies, and the student list's
-- scope, filters, grouping, choices and pagination. Disposable GitHub Actions database only; all fixtures roll back.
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
create temporary table field_ids(name text primary key,id uuid not null default gen_random_uuid());
insert into field_ids(name) values('owner'),('admin'),('instructor'),('student'),('outsider'),('academy'),('other-academy'),
  ('calc'),('revision'),('plain'),('own'),('copy'),
  ('calculus'),('algebra'),('geometry'),('foreign-field');
grant select on field_ids to authenticated;
create function pg_temp.fid(label text) returns uuid language sql as $$ select id from pg_temp.field_ids where name=label $$;
create function pg_temp.fact(label text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims','',true);
  perform set_config('edra.verified_session','',true);
  perform set_config('request.jwt.claim.sub',pg_temp.fid(label)::text,true);
end $$;
create function pg_temp.fcheck(ok boolean,label text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'Lesson fields assertion: %',label; end if; end $$;
create function pg_temp.ferror(statement text,expected text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then
    if position(expected in sqlerrm)>0 then return; end if;
    raise exception 'Expected %, received %',expected,sqlerrm;
  end;
  raise exception 'Expected % but operation succeeded',expected;
end $$;
-- Saves the lesson's stored draft with this field (null clears it).
create function pg_temp.save(label text,field_value jsonb) returns integer language sql as $$
  select public.save_content_lesson(pg_temp.fid('academy'),pg_temp.fid(label),(select version from public.content_lessons where id=pg_temp.fid(label)),
    (select case when field_value is null then draft-'fieldId' else draft||jsonb_build_object('fieldId',field_value) end from public.content_lessons where id=pg_temp.fid(label)))
$$;
create function pg_temp.list(scope text,filters uuid[],by_field boolean,lim integer default 24,skip integer default 0) returns jsonb language sql as $$
  select public.list_my_content_lessons(pg_temp.fid('academy'),skip,lim,'',scope,filters,by_field)
$$;
create function pg_temp.titles(result jsonb) returns text[] language sql as $$
  select coalesce(array_agg(u->>'title' order by o),'{}') from jsonb_array_elements(result->'lessons') with ordinality x(u,o)
$$;

-- Writes only through the commands; reads only for staff.
do $$ declare t text; begin
  foreach t in array array['content_fields'] loop
    if has_table_privilege('anon','public.'||t,'select') or has_table_privilege('authenticated','public.'||t,'insert')
      or has_table_privilege('authenticated','public.'||t,'update') or has_table_privilege('authenticated','public.'||t,'delete')
      or not has_table_privilege('authenticated','public.'||t,'select') then raise exception 'Lesson fields assertion: % grants',t; end if;
  end loop;
  if has_function_privilege('anon','public.save_content_field(uuid,uuid,text)','execute')
    or has_function_privilege('anon','public.retire_content_field(uuid,uuid,uuid)','execute')
    or has_function_privilege('anon','public.list_my_content_lessons(uuid,integer,integer,text,text,uuid[],boolean)','execute')
    or not has_function_privilege('authenticated','public.list_my_content_lessons(uuid,integer,integer,text,text,uuid[],boolean)','execute')
    or has_function_privilege('authenticated','edra_private.content_lesson_field()','execute') then raise exception 'Lesson fields assertion: function grants'; end if;
end $$;

insert into auth.users(id) select id from field_ids where name in ('owner','admin','instructor','student','outsider');
insert into public.academies(id,name,slug,icon,subject,created_by) values
  (pg_temp.fid('academy'),'Lesson fields tests','fields-'||pg_temp.fid('academy'),'school','Math',pg_temp.fid('owner')),
  (pg_temp.fid('other-academy'),'Other lesson fields','fields-b-'||pg_temp.fid('other-academy'),'school','Math',pg_temp.fid('outsider'));
insert into field_ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.fid('academy');
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
  (pg_temp.fid('academy'),pg_temp.fid('owner'),'owner',pg_temp.fid('owner')),
  (pg_temp.fid('academy'),pg_temp.fid('admin'),'admin',pg_temp.fid('owner')),
  (pg_temp.fid('academy'),pg_temp.fid('instructor'),'instructor',pg_temp.fid('owner')),
  (pg_temp.fid('other-academy'),pg_temp.fid('outsider'),'owner',pg_temp.fid('outsider'));
insert into public.academy_levels(academy_id,level_id,sort_order) values(pg_temp.fid('academy'),'secondary-1',0);
select pg_temp.fact('owner');
insert into field_ids(name,id) select 'record',(public.create_student_record(pg_temp.fid('academy'),pg_temp.fid('year'),'Fields student','01088190001','01188199999','secondary-1',null,null,'online_only')).id;
update public.academy_student_profiles profile set user_id=pg_temp.fid('student'),linked_at=now()
  from public.annual_student_records r where r.id=pg_temp.fid('record') and profile.id=r.academy_student_profile_id;

-- Three published lessons with a ready explanation; 'own' is an instructor draft.
do $$ declare label text; asset_id uuid; begin
  foreach label in array array['calc','revision','plain'] loop
    perform public.create_content_lesson(pg_temp.fid('academy'),pg_temp.fid('year'),'secondary-1',null,pg_temp.fid(label),'Lesson '||label);
    asset_id:=gen_random_uuid();
    insert into public.content_assets(id,academy_id,lesson_id,created_by,kind,name,mime_type,status,playback_id)
      values(asset_id,pg_temp.fid('academy'),pg_temp.fid(label),pg_temp.fid('owner'),'video','Fields video','video/mp4','ready','test-playback');
    perform public.save_content_lesson(pg_temp.fid('academy'),pg_temp.fid(label),1,jsonb_build_object('title','Lesson '||label,'description','','accessDays',7,
      'items',jsonb_build_array(jsonb_build_object('id',asset_id,'kind','explanation','title','Explanation','assetId',asset_id))));
    perform public.change_content_lesson(pg_temp.fid('academy'),pg_temp.fid(label),2,'publish');
  end loop;
end $$;
select pg_temp.fact('instructor');
select public.create_content_lesson(pg_temp.fid('academy'),pg_temp.fid('year'),'secondary-1',null,pg_temp.fid('own'),'Instructor lesson');

-- The catalog starts empty; only managers change it.
set local role authenticated;
select pg_temp.fact('owner');
select pg_temp.fcheck(not exists(select 1 from public.content_fields where academy_id=pg_temp.fid('academy')),'a new academy has no fields');
select pg_temp.fact('instructor');
select pg_temp.ferror(format('select public.save_content_field(%L,%L,%L)',pg_temp.fid('academy'),pg_temp.fid('calculus'),'Calculus'),'forbidden');
select pg_temp.fact('student');
select pg_temp.ferror(format('select public.save_content_field(%L,%L,%L)',pg_temp.fid('academy'),pg_temp.fid('calculus'),'Calculus'),'forbidden');
select pg_temp.fact('owner');
select public.save_content_field(pg_temp.fid('academy'),pg_temp.fid('calculus'),'  Calculus ');
select public.save_content_field(pg_temp.fid('academy'),pg_temp.fid('calculus'),'Calculus');
select pg_temp.fact('admin');
select public.save_content_field(pg_temp.fid('academy'),pg_temp.fid('algebra'),'Algebra');
select public.save_content_field(pg_temp.fid('academy'),pg_temp.fid('geometry'),'Geometry');
select pg_temp.ferror(format('select public.save_content_field(%L,gen_random_uuid(),%L)',pg_temp.fid('academy'),'calculus'),'field_name_taken');
select pg_temp.ferror(format('select public.save_content_field(%L,gen_random_uuid(),%L)',pg_temp.fid('academy'),'   '),'validation');
select pg_temp.fact('instructor');
select pg_temp.ferror(format('select public.retire_content_field(%L,%L)',pg_temp.fid('academy'),pg_temp.fid('algebra')),'forbidden');
select pg_temp.fcheck((select count(*)=3 from public.content_fields where academy_id=pg_temp.fid('academy')),'instructors read the catalog');
select pg_temp.fcheck((select name='Calculus' from public.content_fields where id=pg_temp.fid('calculus')),'names are trimmed and a retry changes nothing');
select pg_temp.fact('student');
select pg_temp.fcheck(not exists(select 1 from public.content_fields),'students cannot read the catalog');
select pg_temp.fact('outsider');
select public.save_content_field(pg_temp.fid('other-academy'),pg_temp.fid('foreign-field'),'Physics');
select pg_temp.fcheck(not exists(select 1 from public.content_fields where academy_id=pg_temp.fid('academy')),'other academies cannot read the catalog');
select pg_temp.ferror(format('select public.save_content_field(%L,%L,%L)',pg_temp.fid('other-academy'),pg_temp.fid('calculus'),'Taken'),'not_found');

-- A lesson's field: one id, from the lesson's academy.
select pg_temp.fact('owner');
select pg_temp.ferror(format('select pg_temp.save(%L,%L::jsonb)','calc',to_jsonb(pg_temp.fid('foreign-field'))),'invalid_lesson_field');
select pg_temp.ferror(format('select pg_temp.save(%L,%L::jsonb)','calc',jsonb_build_array(pg_temp.fid('calculus'))),'validation');
select pg_temp.ferror(format('select pg_temp.save(%L,%L::jsonb)','calc','"not-a-field"'),'validation');
select pg_temp.save('calc',to_jsonb(pg_temp.fid('calculus')));
select pg_temp.save('revision',to_jsonb(pg_temp.fid('algebra')));
select pg_temp.fact('instructor');
select pg_temp.save('own',to_jsonb(pg_temp.fid('algebra')));
select pg_temp.ferror(format('select pg_temp.save(%L,%L::jsonb)','calc',to_jsonb(pg_temp.fid('algebra'))),'forbidden');
reset role;
select pg_temp.fcheck((select draft->>'fieldId'=pg_temp.fid('algebra')::text from public.content_lessons where id=pg_temp.fid('own')),'instructors set the field on their own lessons');

-- Students see the published value only: the working field is still a draft.
set local role authenticated;
select pg_temp.fact('student');
select pg_temp.fcheck(jsonb_array_length(pg_temp.list('discover','{}',false)->'fields')=0,'an unpublished field offers no choices');
select pg_temp.fcheck(pg_temp.list('discover','{}',false)->'lessons'->0->'field'='null'::jsonb,'older snapshots have no field');
select pg_temp.fact('owner');
select public.change_content_lesson(pg_temp.fid('academy'),pg_temp.fid('calc'),(select version from public.content_lessons where id=pg_temp.fid('calc')),'publish');
-- 'revision' publishes through a saved version and the scheduled worker.
select public.save_content_draft_version(pg_temp.fid('academy'),pg_temp.fid('revision'),(select version from public.content_lessons where id=pg_temp.fid('revision')));
select public.schedule_content_publication(pg_temp.fid('academy'),pg_temp.fid('revision'),now()+interval '1 hour',0);
reset role;
update public.content_publication_schedules set scheduled_for=clock_timestamp()-interval '1 second',next_attempt_at=clock_timestamp()-interval '1 second' where lesson_id=pg_temp.fid('revision') and state='pending';
select edra_private.run_content_publications(25);
select pg_temp.fcheck((select v.document->>'fieldId'=pg_temp.fid('algebra')::text from public.content_lessons u join public.content_revisions v on v.lesson_id=u.id and v.revision=u.published_revision where u.id=pg_temp.fid('revision')),'scheduled publication publishes the saved version with its field');
select pg_temp.fcheck((select document->'fieldId' is null from public.content_revisions where lesson_id=pg_temp.fid('calc') and revision=1),'earlier snapshots keep their values');

-- Retirement keeps an existing field readable; new choices need an active field; any field can be cleared.
set local role authenticated;
select pg_temp.fact('owner');
select public.retire_content_field(pg_temp.fid('academy'),pg_temp.fid('calculus'));
select public.retire_content_field(pg_temp.fid('academy'),pg_temp.fid('calculus'));
select pg_temp.save('calc',to_jsonb(pg_temp.fid('calculus')));
select pg_temp.ferror(format('select pg_temp.save(%L,%L::jsonb)','plain',to_jsonb(pg_temp.fid('calculus'))),'lesson_field_retired');
select pg_temp.ferror(format('select public.save_content_field(%L,%L,%L)',pg_temp.fid('academy'),pg_temp.fid('calculus'),'Renamed'),'field_retired');
select public.save_content_field(pg_temp.fid('academy'),gen_random_uuid(),'Calculus');
select pg_temp.save('own',null);
select pg_temp.fcheck((select not (draft ? 'fieldId') from public.content_lessons where id=pg_temp.fid('own')),'managers clear the field on academy lessons');

-- Copies start without a field.
select public.copy_content_lesson(pg_temp.fid('academy'),pg_temp.fid('calc'),pg_temp.fid('year'),'secondary-1',null,pg_temp.fid('copy'));
select pg_temp.fcheck((select not (draft ? 'fieldId') from public.content_lessons where id=pg_temp.fid('copy')),'whole-lesson copies start without a field');

-- Student list: choices before the field filter, any listed field, groups before paging, names on each lesson.
select pg_temp.fact('student');
select pg_temp.fcheck(pg_temp.list('discover','{}',false)->'fields'=jsonb_build_array(jsonb_build_object('id',pg_temp.fid('algebra'),'name','Algebra'),jsonb_build_object('id',pg_temp.fid('calculus'),'name','Calculus')),'choices are the published fields present in the list, by name');
select pg_temp.fcheck((select u->'field'=jsonb_build_object('id',pg_temp.fid('calculus'),'name','Calculus') from jsonb_array_elements(pg_temp.list('discover','{}',false)->'lessons') u where u->>'title'='Lesson calc'),'a retired field still names published lessons');
select pg_temp.fcheck(pg_temp.titles(pg_temp.list('discover',array[pg_temp.fid('algebra')],false))=array['Lesson revision'],'a field filter keeps matching lessons');
select pg_temp.fcheck(cardinality(pg_temp.titles(pg_temp.list('discover',array[pg_temp.fid('algebra'),pg_temp.fid('calculus')],false)))=2,'any listed field matches');
select pg_temp.fcheck((select jsonb_array_length(r->'lessons')=0 and jsonb_array_length(r->'fields')=2 from (select pg_temp.list('discover',array[pg_temp.fid('geometry')],false) r) x),'no matches still offers the choices');
select pg_temp.fcheck(pg_temp.titles(pg_temp.list('discover','{}',true))=array['Lesson revision','Lesson calc','Lesson plain'],'grouping orders by field name with lessons without one last');
select pg_temp.fcheck(pg_temp.titles(pg_temp.list('discover',array[pg_temp.fid('calculus')],false,1,0))=array['Lesson calc']
  and (pg_temp.list('discover',array[pg_temp.fid('calculus')],false,1,0)->>'hasMore')='false','a filtered match is on the first page');
select pg_temp.fcheck(jsonb_array_length(pg_temp.list('courses','{}',false)->'lessons')=0 and jsonb_array_length(pg_temp.list('courses','{}',false)->'fields')=0,'My courses keeps only lessons with access, and its choices follow');
select pg_temp.fcheck(jsonb_array_length(public.list_my_content_lessons(pg_temp.fid('academy'))->'lessons')=3,'existing callers keep their arguments');
select pg_temp.ferror(format('select public.list_my_content_lessons(%L,0,24,%L,%L)',pg_temp.fid('academy'),'','everything'),'validation');
select pg_temp.fact('outsider');
select pg_temp.ferror(format('select public.list_my_content_lessons(%L)',pg_temp.fid('academy')),'student_unavailable');
reset role;
rollback;
select 'Lesson fields passed' as result;
