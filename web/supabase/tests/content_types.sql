-- Academy lesson types: default types for new academies, grants and RLS, manager-only catalog commands, trimmed unique names, retries,
-- retirement, the lesson's type validated at the database boundary (academy ownership, retired types),
-- copies, and the published type on the student list. Disposable GitHub Actions database only; all fixtures roll back.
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
create temporary table type_ids(name text primary key,id uuid not null default gen_random_uuid());
insert into type_ids(name) values('owner'),('admin'),('instructor'),('student'),('outsider'),('academy'),('other-academy'),
  ('calc'),('plain'),('copy'),('revision'),('lesson'),('foreign');
grant select on type_ids to authenticated;
create function pg_temp.tid(label text) returns uuid language sql as $$ select id from pg_temp.type_ids where name=label $$;
create function pg_temp.tact(label text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims','',true);
  perform set_config('edra.verified_session','',true);
  perform set_config('request.jwt.claim.sub',pg_temp.tid(label)::text,true);
end $$;
create function pg_temp.tcheck(ok boolean,label text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'Lesson types assertion: %',label; end if; end $$;
create function pg_temp.terror(statement text,expected text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then
    if position(expected in sqlerrm)>0 then return; end if;
    raise exception 'Expected %, received %',expected,sqlerrm;
  end;
  raise exception 'Expected % but operation succeeded',expected;
end $$;
-- Saves the lesson's stored draft with this type (null clears it).
create function pg_temp.save(label text,type_value jsonb) returns integer language sql as $$
  select public.save_content_lesson(pg_temp.tid('academy'),pg_temp.tid(label),(select version from public.content_lessons where id=pg_temp.tid(label)),
    (select case when type_value is null then draft-'typeId' else draft||jsonb_build_object('typeId',type_value) end from public.content_lessons where id=pg_temp.tid(label)))
$$;

-- Writes only through the commands; reads only for staff.
do $$ begin
  if has_table_privilege('anon','public.content_types','select') or has_table_privilege('authenticated','public.content_types','insert')
    or has_table_privilege('authenticated','public.content_types','update') or has_table_privilege('authenticated','public.content_types','delete')
    or not has_table_privilege('authenticated','public.content_types','select') then raise exception 'Lesson types assertion: table grants'; end if;
  if has_function_privilege('anon','public.save_content_type(uuid,uuid,text)','execute')
    or has_function_privilege('anon','public.retire_content_type(uuid,uuid)','execute')
    or not has_function_privilege('authenticated','public.save_content_type(uuid,uuid,text)','execute')
    or has_function_privilege('authenticated','edra_private.content_lesson_type()','execute')
    or has_function_privilege('authenticated','edra_private.add_default_content_types(uuid)','execute') then raise exception 'Lesson types assertion: function grants'; end if;
end $$;

insert into auth.users(id) select id from type_ids where name in ('owner','admin','instructor','student','outsider');
insert into public.academies(id,name,slug,icon,subject,created_by) values
  (pg_temp.tid('academy'),'Lesson types tests','types-'||pg_temp.tid('academy'),'school','Math',pg_temp.tid('owner')),
  (pg_temp.tid('other-academy'),'Other lesson types','types-b-'||pg_temp.tid('other-academy'),'school','Math',pg_temp.tid('outsider'));
insert into type_ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.tid('academy');
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
  (pg_temp.tid('academy'),pg_temp.tid('owner'),'owner',pg_temp.tid('owner')),
  (pg_temp.tid('academy'),pg_temp.tid('admin'),'admin',pg_temp.tid('owner')),
  (pg_temp.tid('academy'),pg_temp.tid('instructor'),'instructor',pg_temp.tid('owner')),
  (pg_temp.tid('other-academy'),pg_temp.tid('outsider'),'owner',pg_temp.tid('outsider'));
insert into public.academy_levels(academy_id,level_id,sort_order) values(pg_temp.tid('academy'),'secondary-1',0);
select pg_temp.tact('owner');
insert into type_ids(name,id) select 'record',(public.create_student_record(pg_temp.tid('academy'),pg_temp.tid('year'),'Types student','01088190002','01188199998','secondary-1',null,null,'online_only')).id;
update public.academy_student_profiles profile set user_id=pg_temp.tid('student'),linked_at=now()
  from public.annual_student_records r where r.id=pg_temp.tid('record') and profile.id=r.academy_student_profile_id;

-- Two published lessons with a ready explanation.
do $$ declare label text; asset_id uuid; begin
  foreach label in array array['calc','plain'] loop
    perform public.create_content_lesson(pg_temp.tid('academy'),pg_temp.tid('year'),'secondary-1',null,pg_temp.tid(label),'Lesson '||label);
    asset_id:=gen_random_uuid();
    insert into public.content_assets(id,academy_id,lesson_id,created_by,kind,name,mime_type,status,playback_id)
      values(asset_id,pg_temp.tid('academy'),pg_temp.tid(label),pg_temp.tid('owner'),'video','Types video','video/mp4','ready','test-playback');
    perform public.save_content_lesson(pg_temp.tid('academy'),pg_temp.tid(label),1,jsonb_build_object('title','Lesson '||label,'description','','accessDays',7,
      'items',jsonb_build_array(jsonb_build_object('id',asset_id,'kind','explanation','title','Explanation','assetId',asset_id))));
    perform public.change_content_lesson(pg_temp.tid('academy'),pg_temp.tid(label),2,'publish');
  end loop;
end $$;

-- New academies start with the default types; managers can still add, rename and retire them.
select pg_temp.tcheck((select array_agg(name order by name)=array['Prerequisites','Revision'] and bool_and(retired_at is null and created_by is null) from public.content_types where academy_id=pg_temp.tid('academy')),'new academies start with Revision and Prerequisites');
select edra_private.add_default_content_types(pg_temp.tid('academy'));
select pg_temp.tcheck((select count(*)=2 from public.content_types where academy_id=pg_temp.tid('academy')),'adding the defaults again changes nothing');

-- Only managers change the catalog; staff of the academy read it.
set local role authenticated;
select pg_temp.tact('instructor');
select pg_temp.terror(format('select public.save_content_type(%L,%L,%L)',pg_temp.tid('academy'),pg_temp.tid('revision'),'Recap'),'forbidden');
select pg_temp.tact('student');
select pg_temp.terror(format('select public.save_content_type(%L,%L,%L)',pg_temp.tid('academy'),pg_temp.tid('revision'),'Recap'),'forbidden');
select pg_temp.tact('owner');
select public.save_content_type(pg_temp.tid('academy'),pg_temp.tid('revision'),'  Recap ');
select public.save_content_type(pg_temp.tid('academy'),pg_temp.tid('revision'),'Recap');
select pg_temp.tact('admin');
select public.save_content_type(pg_temp.tid('academy'),pg_temp.tid('lesson'),'Lesson');
select pg_temp.terror(format('select public.save_content_type(%L,gen_random_uuid(),%L)',pg_temp.tid('academy'),'RECAP'),'field_name_taken');
select pg_temp.terror(format('select public.save_content_type(%L,gen_random_uuid(),%L)',pg_temp.tid('academy'),'  '),'validation');
select pg_temp.tact('instructor');
select pg_temp.terror(format('select public.retire_content_type(%L,%L)',pg_temp.tid('academy'),pg_temp.tid('lesson')),'forbidden');
select pg_temp.tcheck((select count(*)=4 from public.content_types where academy_id=pg_temp.tid('academy')),'instructors read the catalog');
select pg_temp.tcheck((select name='Recap' from public.content_types where id=pg_temp.tid('revision')),'names are trimmed and a retry changes nothing');
select pg_temp.tact('student');
select pg_temp.tcheck(not exists(select 1 from public.content_types),'students cannot read the catalog');
select pg_temp.tact('outsider');
select public.save_content_type(pg_temp.tid('other-academy'),pg_temp.tid('foreign'),'Recap');
select pg_temp.tcheck(not exists(select 1 from public.content_types where academy_id=pg_temp.tid('academy')),'other academies cannot read the catalog');
select pg_temp.terror(format('select public.save_content_type(%L,%L,%L)',pg_temp.tid('other-academy'),pg_temp.tid('revision'),'Taken'),'not_found');

-- A lesson's type: one id, from the lesson's academy.
select pg_temp.tact('owner');
select pg_temp.terror(format('select pg_temp.save(%L,%L::jsonb)','calc',to_jsonb(pg_temp.tid('foreign'))),'invalid_lesson_type');
select pg_temp.terror(format('select pg_temp.save(%L,%L::jsonb)','calc',jsonb_build_array(pg_temp.tid('revision'))),'validation');
select pg_temp.terror(format('select pg_temp.save(%L,%L::jsonb)','calc','"not-a-type"'),'validation');
select pg_temp.save('calc',to_jsonb(pg_temp.tid('revision')));
reset role;
select pg_temp.tcheck((select draft->>'typeId'=pg_temp.tid('revision')::text from public.content_lessons where id=pg_temp.tid('calc')),'managers set a lesson type');

-- Students see the published type only.
set local role authenticated;
select pg_temp.tact('student');
select pg_temp.tcheck((select bool_and(u->'type'='null'::jsonb) from jsonb_array_elements(public.list_my_lesson_curriculum(pg_temp.tid('academy'),'all')->'lessons') u),'an unpublished type stays hidden');
select pg_temp.tact('owner');
select public.change_content_lesson(pg_temp.tid('academy'),pg_temp.tid('calc'),(select version from public.content_lessons where id=pg_temp.tid('calc')),'publish');
select pg_temp.tact('student');
select pg_temp.tcheck((select u->'type'=jsonb_build_object('id',pg_temp.tid('revision'),'name','Recap') from jsonb_array_elements(public.list_my_lesson_curriculum(pg_temp.tid('academy'),'all')->'lessons') u where u->>'title'='Lesson calc'),'the published type is named on the student list');

-- Retirement keeps an existing type readable; new choices need an active type; any type can be cleared.
select pg_temp.tact('owner');
select public.retire_content_type(pg_temp.tid('academy'),pg_temp.tid('revision'));
select public.retire_content_type(pg_temp.tid('academy'),pg_temp.tid('revision'));
select pg_temp.save('calc',to_jsonb(pg_temp.tid('revision')));
select pg_temp.terror(format('select pg_temp.save(%L,%L::jsonb)','plain',to_jsonb(pg_temp.tid('revision'))),'lesson_type_retired');
select pg_temp.terror(format('select public.save_content_type(%L,%L,%L)',pg_temp.tid('academy'),pg_temp.tid('revision'),'Renamed'),'field_retired');
select public.save_content_type(pg_temp.tid('academy'),gen_random_uuid(),'Recap');
select pg_temp.tact('student');
select pg_temp.tcheck((select u->'type'->>'name'='Recap' from jsonb_array_elements(public.list_my_lesson_curriculum(pg_temp.tid('academy'),'all')->'lessons') u where u->>'title'='Lesson calc'),'a retired type still names published lessons');

-- Copies start without a type; clearing removes the key.
select pg_temp.tact('owner');
select public.copy_content_lesson(pg_temp.tid('academy'),pg_temp.tid('calc'),pg_temp.tid('year'),'secondary-1',null,pg_temp.tid('copy'));
select pg_temp.save('calc',null);
reset role;
select pg_temp.tcheck((select not (draft ? 'typeId') from public.content_lessons where id=pg_temp.tid('copy')),'whole-lesson copies start without a type');
select pg_temp.tcheck((select not (draft ? 'typeId') from public.content_lessons where id=pg_temp.tid('calc')),'a type can be cleared');
rollback;
select 'Lesson types passed' as result;
