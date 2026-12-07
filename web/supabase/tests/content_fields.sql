-- Retired lesson Fields (20261212130000_lesson_curriculum.sql): the Field commands and draft validator are
-- gone, working drafts drop fieldId/fields on every write, catalog rows stay readable to staff as history,
-- and the curriculum backfill turns each legacy Field of a program into one top-level section (in name
-- order, deterministic id) with uncategorized lessons at the root. A draft's fieldId wins; otherwise the
-- older `fields` map's selection under the first field name becomes a section named for its option. Disposable GitHub Actions database only;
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
create temporary table field_ids(name text primary key,id uuid not null default gen_random_uuid());
insert into field_ids(name) values('owner'),('instructor'),('outsider'),('academy'),('other-academy'),
  ('first'),('second'),('third'),('plain'),('placed'),('mapped'),('calculus'),('algebra'),('topic'),('geometry'),('zeta'),('other');
grant select on field_ids to authenticated;
create function pg_temp.fid(label text) returns uuid language sql as $$ select id from pg_temp.field_ids where name=label $$;
create function pg_temp.fact(label text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims','',true);
  perform set_config('edra.verified_session','',true);
  perform set_config('request.jwt.claim.sub',pg_temp.fid(label)::text,true);
end $$;
create function pg_temp.fcheck(ok boolean,label text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'Field retirement assertion: %',label; end if; end $$;
-- Root order of a program as names/titles, sections with their children in brackets.
create function pg_temp.tree(program uuid,parent uuid default null) returns text language plpgsql as $$
declare acc text; begin
  select coalesce(string_agg(case when c.section_id is null then l.draft->>'title' else s.name||'['||pg_temp.tree(program,s.id)||']' end,',' order by c.position),'') into acc
  from public.content_curriculum_placements c
  left join public.content_curriculum_sections s on s.id=c.section_id
  left join public.content_lessons l on l.id=c.lesson_id
  where c.program_id=program and c.parent_section_id is not distinct from parent;
  return acc;
end $$;

-- The Field contract is gone; private helpers stay private.
do $$ begin
  if to_regprocedure('public.save_content_field(uuid,uuid,text)') is not null or to_regprocedure('public.retire_content_field(uuid,uuid,uuid)') is not null
    or to_regprocedure('public.save_content_field_option(uuid,uuid,uuid,text)') is not null or to_regprocedure('edra_private.content_lesson_field()') is not null
    or exists(select 1 from pg_trigger where tgrelid='public.content_lessons'::regclass and tgname in ('content_lesson_field_check','content_lesson_fields_check'))
  then raise exception 'Field retirement assertion: field commands remain'; end if;
  if has_function_privilege('authenticated','edra_private.curriculum_backfill(uuid)','execute')
    or has_function_privilege('authenticated','edra_private.content_lesson_retired_fields()','execute') then raise exception 'Field retirement assertion: helper grants'; end if;
  if has_table_privilege('authenticated','public.content_fields','insert') or not has_table_privilege('authenticated','public.content_fields','select') then
    raise exception 'Field retirement assertion: catalog grants'; end if;
end $$;

insert into auth.users(id) select id from field_ids where name in ('owner','instructor','outsider');
insert into public.academies(id,name,slug,icon,subject,created_by) values
  (pg_temp.fid('academy'),'Field retirement tests','fields-'||pg_temp.fid('academy'),'school','Math',pg_temp.fid('owner')),
  (pg_temp.fid('other-academy'),'Other field retirement','fields-b-'||pg_temp.fid('other-academy'),'school','Math',pg_temp.fid('outsider'));
insert into field_ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.fid('academy');
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
  (pg_temp.fid('academy'),pg_temp.fid('owner'),'owner',pg_temp.fid('owner')),
  (pg_temp.fid('academy'),pg_temp.fid('instructor'),'instructor',pg_temp.fid('owner')),
  (pg_temp.fid('other-academy'),pg_temp.fid('outsider'),'owner',pg_temp.fid('outsider'));
insert into public.academy_levels(academy_id,level_id,sort_order) values(pg_temp.fid('academy'),'secondary-1',0);
-- Historical catalog rows, as the retired commands left them (one retired).
insert into public.content_fields(id,academy_id,name,retired_at,created_by) values
  (pg_temp.fid('calculus'),pg_temp.fid('academy'),'Calculus',null,pg_temp.fid('owner')),
  (pg_temp.fid('algebra'),pg_temp.fid('academy'),'Algebra',now(),pg_temp.fid('owner')),
  (pg_temp.fid('topic'),pg_temp.fid('academy'),'Topic',null,pg_temp.fid('owner')),
  (pg_temp.fid('zeta'),pg_temp.fid('academy'),'Zeta',null,pg_temp.fid('owner'));
-- Options from the older field-to-option model, still in place.
insert into public.content_field_options(id,academy_id,field_id,name,created_by) values
  (pg_temp.fid('geometry'),pg_temp.fid('academy'),pg_temp.fid('topic'),'Geometry',pg_temp.fid('owner')),
  (pg_temp.fid('other'),pg_temp.fid('academy'),pg_temp.fid('zeta'),'Other',pg_temp.fid('owner'));

select pg_temp.fact('owner');
do $$ declare label text; begin
  foreach label in array array['first','second','third','plain','placed','mapped'] loop
    perform public.create_content_lesson(pg_temp.fid('academy'),pg_temp.fid('year'),'secondary-1',null,pg_temp.fid(label),'Lesson '||label);
    update public.content_lessons set created_at=clock_timestamp() where id=pg_temp.fid(label);
  end loop;
end $$;
insert into field_ids(name,id) select 'program',program_id from public.content_lessons where id=pg_temp.fid('first');

-- New writes drop fields: every lesson write, from any command.
select public.save_content_lesson(pg_temp.fid('academy'),pg_temp.fid('plain'),1,
  (select draft||jsonb_build_object('fieldId',pg_temp.fid('calculus'),'fields',jsonb_build_object(pg_temp.fid('calculus'),pg_temp.fid('algebra'))) from public.content_lessons where id=pg_temp.fid('plain')));
select pg_temp.fcheck((select not (draft ? 'fieldId') and not (draft ? 'fields') and version=2 from public.content_lessons where id=pg_temp.fid('plain')),'a saved draft drops its fields');

-- Legacy lessons, as they were before the cutover: classified and unplaced.
alter table public.content_lessons disable trigger content_lesson_retired_fields;
update public.content_lessons set draft=draft||jsonb_build_object('fieldId',pg_temp.fid('calculus')) where id in (pg_temp.fid('first'),pg_temp.fid('third'));
update public.content_lessons set draft=draft||jsonb_build_object('fieldId',pg_temp.fid('algebra'),'fields',jsonb_build_object(pg_temp.fid('topic'),pg_temp.fid('geometry'))) where id=pg_temp.fid('second');
update public.content_lessons set draft=draft||jsonb_build_object('fields',jsonb_build_object(pg_temp.fid('zeta'),pg_temp.fid('other'),pg_temp.fid('topic'),pg_temp.fid('geometry'),gen_random_uuid(),gen_random_uuid()))
  where id=pg_temp.fid('mapped');
alter table public.content_lessons enable trigger content_lesson_retired_fields;
delete from public.content_curriculum_placements where program_id=pg_temp.fid('program') and lesson_id<>pg_temp.fid('placed');
update public.content_curriculum_placements set position=0 where lesson_id=pg_temp.fid('placed');
create temporary table before_backfill as select curriculum_revision from public.content_programs where id=pg_temp.fid('program');

create temporary table drafts_before as select id,draft,version,updated_at from public.content_lessons where program_id=pg_temp.fid('program');

-- Backfill: retired fields too, by name, oldest lessons first; already placed lessons stay where they are.
select edra_private.curriculum_backfill(pg_temp.fid('program'));
select pg_temp.fcheck(pg_temp.tree(pg_temp.fid('program'))='Lesson placed,Algebra[Lesson second],Calculus[Lesson first,Lesson third],Geometry[Lesson mapped],Lesson plain','fields become top-level sections');
select pg_temp.fcheck((select count(*)=3 from public.content_curriculum_sections where program_id=pg_temp.fid('program')
  and id in (md5(pg_temp.fid('program')::text||':field:'||pg_temp.fid('calculus')::text)::uuid,md5(pg_temp.fid('program')::text||':field:'||pg_temp.fid('algebra')::text)::uuid,
    md5(pg_temp.fid('program')::text||':option:'||pg_temp.fid('geometry')::text)::uuid)),'section ids derive from program and field or option');
select pg_temp.fcheck(not exists(select 1 from public.content_lessons l join drafts_before b using (id) where (l.draft,l.version,l.updated_at) is distinct from (b.draft,b.version,b.updated_at)),
  'placement leaves drafts, versions and timestamps alone');
select pg_temp.fcheck((select curriculum_revision=(select curriculum_revision from before_backfill)+1 from public.content_programs where id=pg_temp.fid('program')),'one backfill is one revision');
select edra_private.curriculum_backfill(pg_temp.fid('program'));
select pg_temp.fcheck(pg_temp.tree(pg_temp.fid('program'))='Lesson placed,Algebra[Lesson second],Calculus[Lesson first,Lesson third],Geometry[Lesson mapped],Lesson plain'
  and (select curriculum_revision=(select curriculum_revision from before_backfill)+1 from public.content_programs where id=pg_temp.fid('program')),'a second backfill changes nothing');

-- Stored legacy values leave working drafts on their next write; the catalog stays readable to staff only.
select public.save_content_lesson(pg_temp.fid('academy'),pg_temp.fid('first'),(select version from public.content_lessons where id=pg_temp.fid('first')),
  (select draft from public.content_lessons where id=pg_temp.fid('first')));
select pg_temp.fcheck((select not (draft ? 'fieldId') from public.content_lessons where id=pg_temp.fid('first')),'a legacy field leaves the draft on save');
set local role authenticated;
select pg_temp.fact('instructor');
select pg_temp.fcheck((select array_agg(name order by name)=array['Algebra','Calculus','Topic','Zeta'] from public.content_fields where academy_id=pg_temp.fid('academy')),'staff still read historical fields');
select pg_temp.fact('outsider');
select pg_temp.fcheck(not exists(select 1 from public.content_fields where academy_id=pg_temp.fid('academy')),'other academies cannot read them');
reset role;
rollback;
select 'Field retirement passed' as result;
