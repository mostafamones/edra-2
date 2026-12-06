-- Academy unit fields: grants and RLS, manager-only catalog commands, trimmed unique names, retries,
-- retirement, selection validation at the database boundary (field/option/academy ownership, retired
-- entries), draft versus published values, saved versions, copies, and the student list's scope,
-- filters, grouping, choices and pagination. Disposable GitHub Actions database only; all fixtures roll back.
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
  ('subject'),('type'),('calculus'),('algebra'),('revise'),('lesson'),('foreign-field'),('foreign-option');
grant select on field_ids to authenticated;
create function pg_temp.fid(label text) returns uuid language sql as $$ select id from pg_temp.field_ids where name=label $$;
create function pg_temp.fact(label text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims','',true);
  perform set_config('edra.verified_session','',true);
  perform set_config('request.jwt.claim.sub',pg_temp.fid(label)::text,true);
end $$;
create function pg_temp.fcheck(ok boolean,label text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'Unit fields assertion: %',label; end if; end $$;
create function pg_temp.ferror(statement text,expected text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then
    if position(expected in sqlerrm)>0 then return; end if;
    raise exception 'Expected %, received %',expected,sqlerrm;
  end;
  raise exception 'Expected % but operation succeeded',expected;
end $$;
-- The unit's stored draft with these selections (null clears them).
create function pg_temp.with_fields(label text,selections jsonb) returns jsonb language sql as $$
  select case when selections is null then draft-'fields' else draft||jsonb_build_object('fields',selections) end from public.content_units where id=pg_temp.fid(label)
$$;
create function pg_temp.save(label text,selections jsonb) returns integer language sql as $$
  select public.save_content_unit(pg_temp.fid('academy'),pg_temp.fid(label),(select version from public.content_units where id=pg_temp.fid(label)),pg_temp.with_fields(label,selections))
$$;
create function pg_temp.list(scope text,filters jsonb,grouping uuid,lim integer default 24,skip integer default 0) returns jsonb language sql as $$
  select public.list_my_content_units(pg_temp.fid('academy'),skip,lim,'',scope,filters,grouping)
$$;
create function pg_temp.titles(result jsonb) returns text[] language sql as $$
  select coalesce(array_agg(u->>'title' order by o),'{}') from jsonb_array_elements(result->'units') with ordinality x(u,o)
$$;

-- Writes only through the commands; reads only for staff.
do $$ declare t text; begin
  foreach t in array array['content_fields','content_field_options'] loop
    if has_table_privilege('anon','public.'||t,'select') or has_table_privilege('authenticated','public.'||t,'insert')
      or has_table_privilege('authenticated','public.'||t,'update') or has_table_privilege('authenticated','public.'||t,'delete')
      or not has_table_privilege('authenticated','public.'||t,'select') then raise exception 'Unit fields assertion: % grants',t; end if;
  end loop;
  if has_function_privilege('anon','public.save_content_field(uuid,uuid,text)','execute')
    or has_function_privilege('anon','public.save_content_field_option(uuid,uuid,uuid,text)','execute')
    or has_function_privilege('anon','public.retire_content_field(uuid,uuid,uuid)','execute')
    or has_function_privilege('anon','public.list_my_content_units(uuid,integer,integer,text,text,jsonb,uuid)','execute')
    or not has_function_privilege('authenticated','public.list_my_content_units(uuid,integer,integer,text,text,jsonb,uuid)','execute')
    or has_function_privilege('authenticated','edra_private.content_unit_fields()','execute') then raise exception 'Unit fields assertion: function grants'; end if;
end $$;

insert into auth.users(id) select id from field_ids where name in ('owner','admin','instructor','student','outsider');
insert into public.academies(id,name,slug,icon,subject,created_by) values
  (pg_temp.fid('academy'),'Unit fields tests','fields-'||pg_temp.fid('academy'),'school','Math',pg_temp.fid('owner')),
  (pg_temp.fid('other-academy'),'Other unit fields','fields-b-'||pg_temp.fid('other-academy'),'school','Math',pg_temp.fid('outsider'));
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

-- Three published units with a ready explanation; 'own' is an instructor draft.
do $$ declare label text; asset_id uuid; begin
  foreach label in array array['calc','revision','plain'] loop
    perform public.create_content_unit(pg_temp.fid('academy'),pg_temp.fid('year'),'secondary-1',null,pg_temp.fid(label),'Lesson '||label);
    asset_id:=gen_random_uuid();
    insert into public.content_assets(id,academy_id,unit_id,created_by,kind,name,mime_type,status,playback_id)
      values(asset_id,pg_temp.fid('academy'),pg_temp.fid(label),pg_temp.fid('owner'),'video','Fields video','video/mp4','ready','test-playback');
    perform public.save_content_unit(pg_temp.fid('academy'),pg_temp.fid(label),1,jsonb_build_object('title','Lesson '||label,'description','','accessDays',7,
      'items',jsonb_build_array(jsonb_build_object('id',asset_id,'kind','explanation','title','Explanation','assetId',asset_id))));
    perform public.change_content_unit(pg_temp.fid('academy'),pg_temp.fid(label),2,'publish');
  end loop;
end $$;
select pg_temp.fact('instructor');
select public.create_content_unit(pg_temp.fid('academy'),pg_temp.fid('year'),'secondary-1',null,pg_temp.fid('own'),'Instructor lesson');

-- The catalog starts empty; only managers change it.
set local role authenticated;
select pg_temp.fact('owner');
select pg_temp.fcheck(not exists(select 1 from public.content_fields where academy_id=pg_temp.fid('academy')),'a new academy has no fields');
select pg_temp.fact('instructor');
select pg_temp.ferror(format('select public.save_content_field(%L,%L,%L)',pg_temp.fid('academy'),pg_temp.fid('subject'),'Subject'),'forbidden');
select pg_temp.fact('outsider');
select pg_temp.ferror(format('select public.save_content_field(%L,%L,%L)',pg_temp.fid('academy'),pg_temp.fid('subject'),'Subject'),'forbidden');
select pg_temp.fact('student');
select pg_temp.ferror(format('select public.save_content_field(%L,%L,%L)',pg_temp.fid('academy'),pg_temp.fid('subject'),'Subject'),'forbidden');
select pg_temp.fact('owner');
select public.save_content_field(pg_temp.fid('academy'),pg_temp.fid('subject'),'  Subject ');
select public.save_content_field(pg_temp.fid('academy'),pg_temp.fid('subject'),'Subject');
select pg_temp.fact('admin');
select public.save_content_field(pg_temp.fid('academy'),pg_temp.fid('type'),'Type');
select pg_temp.ferror(format('select public.save_content_field(%L,gen_random_uuid(),%L)',pg_temp.fid('academy'),'subject'),'field_name_taken');
select pg_temp.ferror(format('select public.save_content_field(%L,gen_random_uuid(),%L)',pg_temp.fid('academy'),'   '),'validation');
select public.save_content_field_option(pg_temp.fid('academy'),pg_temp.fid('subject'),pg_temp.fid('calculus'),'Calculus');
select public.save_content_field_option(pg_temp.fid('academy'),pg_temp.fid('subject'),pg_temp.fid('algebra'),'Algebra');
select public.save_content_field_option(pg_temp.fid('academy'),pg_temp.fid('type'),pg_temp.fid('revise'),'Revision');
select public.save_content_field_option(pg_temp.fid('academy'),pg_temp.fid('type'),pg_temp.fid('lesson'),'Lesson');
select pg_temp.ferror(format('select public.save_content_field_option(%L,%L,gen_random_uuid(),%L)',pg_temp.fid('academy'),pg_temp.fid('subject'),'CALCULUS'),'field_name_taken');
-- The same name is fine under another field, and an option id can't move between fields.
select public.save_content_field_option(pg_temp.fid('academy'),pg_temp.fid('type'),gen_random_uuid(),'Algebra');
select pg_temp.ferror(format('select public.save_content_field_option(%L,%L,%L,%L)',pg_temp.fid('academy'),pg_temp.fid('type'),pg_temp.fid('calculus'),'Moved'),'not_found');
select pg_temp.fact('instructor');
select pg_temp.ferror(format('select public.save_content_field_option(%L,%L,gen_random_uuid(),%L)',pg_temp.fid('academy'),pg_temp.fid('subject'),'Geometry'),'forbidden');
select pg_temp.ferror(format('select public.retire_content_field(%L,%L,%L)',pg_temp.fid('academy'),pg_temp.fid('subject'),pg_temp.fid('algebra')),'forbidden');
select pg_temp.fcheck((select count(*)=2 from public.content_fields where academy_id=pg_temp.fid('academy')),'instructors read the catalog');
select pg_temp.fcheck((select name='Subject' from public.content_fields where id=pg_temp.fid('subject')),'names are trimmed and a retry changes nothing');
select pg_temp.fact('student');
select pg_temp.fcheck(not exists(select 1 from public.content_fields) and not exists(select 1 from public.content_field_options),'students cannot read the catalog');
-- Another academy with different options.
select pg_temp.fact('outsider');
select public.save_content_field(pg_temp.fid('other-academy'),pg_temp.fid('foreign-field'),'Subject');
select public.save_content_field_option(pg_temp.fid('other-academy'),pg_temp.fid('foreign-field'),pg_temp.fid('foreign-option'),'Physics');
select pg_temp.fcheck(not exists(select 1 from public.content_fields where academy_id=pg_temp.fid('academy')),'other academies cannot read the catalog');
select pg_temp.ferror(format('select public.save_content_field(%L,%L,%L)',pg_temp.fid('other-academy'),pg_temp.fid('subject'),'Taken'),'not_found');
select pg_temp.ferror(format('select public.retire_content_field(%L,%L)',pg_temp.fid('academy'),pg_temp.fid('subject')),'forbidden');

-- Selections: one option per field, from that field, in the unit's academy.
select pg_temp.fact('owner');
select pg_temp.ferror(format('select pg_temp.save(%L,%L::jsonb)','calc',jsonb_build_object(pg_temp.fid('subject'),pg_temp.fid('revise'))),'invalid_field_option');
select pg_temp.ferror(format('select pg_temp.save(%L,%L::jsonb)','calc',jsonb_build_object(pg_temp.fid('foreign-field'),pg_temp.fid('foreign-option'))),'invalid_field_option');
select pg_temp.ferror(format('select pg_temp.save(%L,%L::jsonb)','calc',jsonb_build_object(pg_temp.fid('subject'),jsonb_build_array(pg_temp.fid('calculus')))),'validation');
select pg_temp.ferror(format('select pg_temp.save(%L,%L::jsonb)','calc','{"not-a-field":"x"}'),'validation');
select pg_temp.save('calc',jsonb_build_object(pg_temp.fid('subject'),pg_temp.fid('calculus'),pg_temp.fid('type'),pg_temp.fid('revise')));
select pg_temp.save('revision',jsonb_build_object(pg_temp.fid('type'),pg_temp.fid('revise')));
select pg_temp.fact('instructor');
select pg_temp.save('own',jsonb_build_object(pg_temp.fid('subject'),pg_temp.fid('algebra')));
select pg_temp.ferror(format('select pg_temp.save(%L,%L::jsonb)','calc',jsonb_build_object(pg_temp.fid('subject'),pg_temp.fid('algebra'))),'forbidden');
reset role;
select pg_temp.fcheck((select draft->'fields'->>pg_temp.fid('subject')::text=pg_temp.fid('algebra')::text from public.content_units where id=pg_temp.fid('own')),'instructors set fields on their own units');

-- Students see the published values only: the working selections are still drafts.
set local role authenticated;
select pg_temp.fact('student');
select pg_temp.fcheck(jsonb_array_length(pg_temp.list('discover','{}',null)->'fields')=0,'unpublished selections offer no choices');
select pg_temp.fcheck(pg_temp.list('discover','{}',null)->'units'->0->'fields'='{}'::jsonb,'older snapshots read as unassigned');
select pg_temp.fact('owner');
select public.change_content_unit(pg_temp.fid('academy'),pg_temp.fid('calc'),(select version from public.content_units where id=pg_temp.fid('calc')),'publish');
-- 'revision' publishes through a saved version and the scheduled worker.
select public.save_content_draft_version(pg_temp.fid('academy'),pg_temp.fid('revision'),(select version from public.content_units where id=pg_temp.fid('revision')));
select public.schedule_content_publication(pg_temp.fid('academy'),pg_temp.fid('revision'),now()+interval '1 hour',0);
reset role;
update public.content_publication_schedules set scheduled_for=clock_timestamp()-interval '1 second',next_attempt_at=clock_timestamp()-interval '1 second' where unit_id=pg_temp.fid('revision') and state='pending';
select edra_private.run_content_publications(25);
select pg_temp.fcheck((select v.document->'fields'->>pg_temp.fid('type')::text=pg_temp.fid('revise')::text from public.content_units u join public.content_revisions v on v.unit_id=u.id and v.revision=u.published_revision where u.id=pg_temp.fid('revision')),'scheduled publication publishes the saved version with its selections');
select pg_temp.fcheck((select document->'fields' is null from public.content_revisions where unit_id=pg_temp.fid('calc') and revision=1),'earlier snapshots keep their values');

-- Retirement keeps existing values readable; new selections need active entries; any value can be cleared.
set local role authenticated;
select pg_temp.fact('owner');
select public.retire_content_field(pg_temp.fid('academy'),pg_temp.fid('subject'),pg_temp.fid('calculus'));
select public.retire_content_field(pg_temp.fid('academy'),pg_temp.fid('subject'),pg_temp.fid('calculus'));
select pg_temp.save('calc',(select draft->'fields' from public.content_units where id=pg_temp.fid('calc')));
select pg_temp.ferror(format('select pg_temp.save(%L,%L::jsonb)','plain',jsonb_build_object(pg_temp.fid('subject'),pg_temp.fid('calculus'))),'field_option_retired');
select pg_temp.ferror(format('select public.save_content_field_option(%L,%L,%L,%L)',pg_temp.fid('academy'),pg_temp.fid('subject'),pg_temp.fid('calculus'),'Renamed'),'field_retired');
select public.save_content_field_option(pg_temp.fid('academy'),pg_temp.fid('subject'),gen_random_uuid(),'Calculus');
select pg_temp.save('own',null);
select pg_temp.fcheck((select not (draft ? 'fields') from public.content_units where id=pg_temp.fid('own')),'managers clear selections on academy units');

-- Copies start unassigned.
select public.copy_content_unit(pg_temp.fid('academy'),pg_temp.fid('calc'),pg_temp.fid('year'),'secondary-1',null,pg_temp.fid('copy'));
select pg_temp.fcheck((select not (draft ? 'fields') from public.content_units where id=pg_temp.fid('copy')),'whole-unit copies start without selections');

-- Student list: choices before field filters, any option within a field, all fields together, groups before paging.
select pg_temp.fact('student');
select pg_temp.fcheck((select jsonb_agg(f->>'name' order by o)='["Subject","Type"]' and (pg_temp.list('discover','{}',null)->'fields'->1->'options')=jsonb_build_array(jsonb_build_object('id',pg_temp.fid('revise'),'name','Revision'))
  from jsonb_array_elements(pg_temp.list('discover','{}',null)->'fields') with ordinality x(f,o)),'choices are the published values present in the list');
select pg_temp.fcheck(pg_temp.titles(pg_temp.list('discover',jsonb_build_object(pg_temp.fid('type'),jsonb_build_array(pg_temp.fid('revise'))),null))@>array['Lesson calc','Lesson revision']
  and cardinality(pg_temp.titles(pg_temp.list('discover',jsonb_build_object(pg_temp.fid('type'),jsonb_build_array(pg_temp.fid('revise'))),null)))=2,'a field filter keeps matching units');
select pg_temp.fcheck(pg_temp.titles(pg_temp.list('discover',jsonb_build_object(pg_temp.fid('type'),jsonb_build_array(pg_temp.fid('revise')),pg_temp.fid('subject'),jsonb_build_array(pg_temp.fid('calculus'))),null))=array['Lesson calc'],'filters across fields combine');
select pg_temp.fcheck((select jsonb_array_length(r->'units')=0 and jsonb_array_length(r->'fields')=2 from (select pg_temp.list('discover',jsonb_build_object(pg_temp.fid('subject'),jsonb_build_array(pg_temp.fid('algebra'))),null) r) x),'no matches still offers the choices');
select pg_temp.fcheck((pg_temp.titles(pg_temp.list('discover','{}',pg_temp.fid('subject'))))[1]='Lesson calc','grouping puts assigned units first and Unassigned last');
select pg_temp.fcheck(pg_temp.titles(pg_temp.list('discover',jsonb_build_object(pg_temp.fid('subject'),jsonb_build_array(pg_temp.fid('calculus'))),null,1,0))=array['Lesson calc']
  and (pg_temp.list('discover',jsonb_build_object(pg_temp.fid('subject'),jsonb_build_array(pg_temp.fid('calculus'))),null,1,0)->>'hasMore')='false','a filtered match is on the first page');
select pg_temp.fcheck(jsonb_array_length(pg_temp.list('courses','{}',null)->'units')=0 and jsonb_array_length(pg_temp.list('courses','{}',null)->'fields')=0,'My courses keeps only units with access, and its choices follow');
select pg_temp.fcheck(jsonb_array_length(public.list_my_content_units(pg_temp.fid('academy'))->'units')=3,'existing callers keep their arguments');
select pg_temp.ferror(format('select public.list_my_content_units(%L,0,24,%L,%L)',pg_temp.fid('academy'),'','everything'),'validation');
select pg_temp.ferror(format('select public.list_my_content_units(%L,0,24,%L,%L,%L::jsonb)',pg_temp.fid('academy'),'','discover','{"x":[]}'),'validation');
select pg_temp.fact('outsider');
select pg_temp.ferror(format('select public.list_my_content_units(%L)',pg_temp.fid('academy')),'student_unavailable');
reset role;
rollback;
select 'Unit fields passed' as result;
