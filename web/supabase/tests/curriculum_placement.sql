-- Lesson curriculum placement contract (content-and-learning.md "Curriculum placement and planning",
-- routing.md "Lesson curriculum cutover contract"): one tree per program with sections and lessons
-- interleaved in authored order, exactly one placement per lesson, atomic create/move/reorder with an
-- expected program revision, cross-program and cross-academy denial, cycle rejection, track removal
-- moving the track tree into a new section of the grade-wide program. Disposable GitHub Actions database
-- only; all fixtures roll back.
--
-- Schema contract this suite expects (written by the curriculum migration, not here):
--   public.content_programs.curriculum_revision integer not null default 0
--     +1 for every committed placement change in that program.
--   public.content_curriculum_sections(id uuid pk, academy_id, program_id, name text 1..200 trimmed,
--     created_by, created_at) with (academy_id, program_id) -> content_programs.
--   public.content_curriculum_placements(academy_id, program_id, lesson_id uuid null, section_id uuid null,
--     parent_section_id uuid null, position integer >= 0): exactly one of lesson_id/section_id, unique
--     lesson_id, unique section_id, lesson and parent section in the same academy and program,
--     positions dense from 0 per (program, parent), no cycles (immediate check).
--   public.content_curriculum_sections.require_lesson_order and placements.optional_review (lessons only),
--     both manager-only; public.content_lessons.planned_publication_date, private to never-published drafts.
-- Commands (security definer, authenticated only), each returning jsonb {"revision": <new revision>}:
--   public.get_content_curriculum(p_academy_id uuid, p_program_id uuid) returns jsonb
--     {"programId","revision","items":[{"kind","id","parentId","position",...}]} in preorder.
--   public.create_curriculum_section(p_academy_id uuid, p_program_id uuid, p_expected_revision integer,
--     p_section_id uuid, p_name text, p_parent_id uuid, p_position integer)
--   public.create_curriculum_lesson(p_academy_id uuid, p_program_id uuid, p_expected_revision integer,
--     p_lesson_id uuid, p_title text, p_parent_id uuid, p_position integer)
--   public.move_curriculum_item(p_academy_id uuid, p_program_id uuid, p_expected_revision integer,
--     p_item_kind text, p_item_id uuid, p_parent_id uuid, p_position integer)
--   public.update_curriculum_section(p_academy_id, p_program_id, p_expected_revision, p_section_id, p_name text,
--     p_require_lesson_order boolean)  -- null keeps a value
--   public.set_curriculum_optional_review(p_academy_id, p_program_id, p_expected_revision, p_lesson_id, p_optional boolean)
--   public.set_content_lesson_planned_date(p_academy_id, p_lesson_id, p_date date) returns void
--   p_parent_id null = program root; p_position is the 0-based index among the destination siblings
--   after removing the moving item; null appends. Errors: forbidden, not_found (anything outside the
--   named academy/program), curriculum_conflict (stale revision), curriculum_cycle, validation,
--   year_closed. A create whose id already exists for the same caller and program returns the current
--   revision unchanged, before the revision check. Existing create_content_lesson places a new lesson at the end of its program root.
begin;

create function public.edra_test_start_fixture_year() returns trigger language plpgsql as $fixture$
begin
  new.student_learning_started_at := coalesce(new.student_learning_started_at, now());
  new.student_learning_start_source := coalesce(new.student_learning_start_source, 'legacy');
  return new;
end $fixture$;
create trigger edra_test_fixture_year_started before insert on public.academic_years
for each row execute function public.edra_test_start_fixture_year();
update edra_private.offering_release set enabled=true;
do $$ begin
  if (select count(*) from edra_db_test.target)<>1 or not exists(select 1 from edra_db_test.target where name like 'edra-db-check-%') then raise exception 'Isolated Edra test target required'; end if;
end $$;

create temporary table cur_ids(name text primary key,id uuid not null default gen_random_uuid());
insert into cur_ids(name) values('owner'),('admin'),('instructor'),('instructor-b'),('stranger'),('outsider'),('academy'),('other-academy'),
  ('sci'),('lit'),('seed-sci'),('seed-lit'),('seed-level'),('seed-other'),('foreign-section'),
  ('unit1'),('unit2'),('lit-section'),('l1'),('l2'),('own'),('bad-lesson'),('bad-section');
grant select on cur_ids to authenticated;
create function pg_temp.cid(label text) returns uuid language sql as $$ select id from pg_temp.cur_ids where name=label $$;
create function pg_temp.label(item uuid) returns text language sql as $$ select name from pg_temp.cur_ids where id=item $$;
create function pg_temp.act(label text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims','',true);
  perform set_config('edra.verified_session','',true);
  perform set_config('request.jwt.claim.sub',coalesce(pg_temp.cid(label)::text,''),true);
end $$;
create function pg_temp.check(ok boolean,label text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'Curriculum assertion: %',label; end if; end $$;
create function pg_temp.fails_with(statement text,expected text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then
    if position(expected in sqlerrm)>0 then return; end if;
    raise exception 'Expected %, received %',expected,sqlerrm;
  end;
  raise exception 'Expected % but operation succeeded',expected;
end $$;
create function pg_temp.read(program text) returns jsonb language sql as $$
  select public.get_content_curriculum(pg_temp.cid('academy'),pg_temp.cid(program))
$$;
create function pg_temp.rev(program text) returns integer language sql as $$ select (pg_temp.read(program)->>'revision')::integer $$;
-- Compact tree from the staff read, e.g. 'seed-sci,unit1[unit2[],l1]'; sections always show brackets.
create function pg_temp.shape_of(tree jsonb,parent uuid) returns text language plpgsql as $$
declare acc text:=''; item jsonb;
begin
  for item in select i from jsonb_array_elements(tree->'items') i
    where (i->>'parentId')::uuid is not distinct from parent order by (i->>'position')::integer loop
    acc:=acc||case when acc='' then '' else ',' end||coalesce(pg_temp.label((item->>'id')::uuid),item->>'id')
      ||case when item->>'kind'='section' then '['||pg_temp.shape_of(tree,(item->>'id')::uuid)||']' else '' end;
  end loop;
  return acc;
end $$;
create function pg_temp.shape(program text) returns text language sql as $$ select pg_temp.shape_of(pg_temp.read(program),null) $$;
create function pg_temp.section(program text,section text,name text,parent text,pos integer,expected integer default null) returns integer language sql as $$
  select (public.create_curriculum_section(pg_temp.cid('academy'),pg_temp.cid(program),coalesce(expected,pg_temp.rev(program)),
    pg_temp.cid(section),name,pg_temp.cid(parent),pos)->>'revision')::integer
$$;
create function pg_temp.lesson(program text,lesson text,title text,parent text,pos integer) returns integer language sql as $$
  select (public.create_curriculum_lesson(pg_temp.cid('academy'),pg_temp.cid(program),pg_temp.rev(program),
    pg_temp.cid(lesson),title,pg_temp.cid(parent),pos)->>'revision')::integer
$$;
create function pg_temp.mv(program text,kind text,item text,parent text,pos integer,expected integer default null) returns integer language sql as $$
  select (public.move_curriculum_item(pg_temp.cid('academy'),pg_temp.cid(program),coalesce(expected,pg_temp.rev(program)),
    kind,pg_temp.cid(item),pg_temp.cid(parent),pos)->>'revision')::integer
$$;
-- Writes only through the commands; private helpers stay private.
do $$ declare t text; f text; begin
  foreach t in array array['content_curriculum_sections','content_curriculum_placements'] loop
    if has_table_privilege('anon','public.'||t,'select') or has_table_privilege('authenticated','public.'||t,'insert')
      or has_table_privilege('authenticated','public.'||t,'update') or has_table_privilege('authenticated','public.'||t,'delete')
      or not has_table_privilege('authenticated','public.'||t,'select') then raise exception 'Curriculum assertion: % grants',t; end if;
  end loop;
  foreach f in array array['public.get_content_curriculum(uuid,uuid)',
    'public.create_curriculum_section(uuid,uuid,integer,uuid,text,uuid,integer)',
    'public.create_curriculum_lesson(uuid,uuid,integer,uuid,text,uuid,integer)',
    'public.move_curriculum_item(uuid,uuid,integer,text,uuid,uuid,integer)',
    'public.update_curriculum_section(uuid,uuid,integer,uuid,text,boolean)',
    'public.set_curriculum_optional_review(uuid,uuid,integer,uuid,boolean)',
    'public.set_curriculum_section_artwork(uuid,uuid,integer,uuid,text,text)',
    'public.set_content_lesson_artwork(uuid,uuid,text,text)',
    'public.set_content_lesson_planned_date(uuid,uuid,date)',
    'public.open_content_program(uuid,uuid,text,uuid)'] loop
    if has_function_privilege('anon',f,'execute') or not has_function_privilege('authenticated',f,'execute') then raise exception 'Curriculum assertion: % grants',f; end if;
  end loop;
  if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='edra_private'
    and (p.proname like 'curriculum%' or p.proname='content_level_program') and has_function_privilege('authenticated',p.oid,'execute')) then
    raise exception 'Curriculum assertion: private helpers are executable';
  end if;
  if has_column_privilege('authenticated','public.content_programs','curriculum_revision','update') then raise exception 'Curriculum assertion: revision is command-owned'; end if;
end $$;

-- Fixtures: academy A offers Secondary 1 with Science and Literature tracks; academy B is separate.
insert into auth.users(id) select id from cur_ids where name in ('owner','admin','instructor','instructor-b','stranger','outsider');
insert into public.academies(id,name,slug,icon,subject,created_by) values
  (pg_temp.cid('academy'),'Curriculum tests','curriculum-'||pg_temp.cid('academy'),'school','Math',pg_temp.cid('owner')),
  (pg_temp.cid('other-academy'),'Other curriculum','curriculum-b-'||pg_temp.cid('other-academy'),'school','Math',pg_temp.cid('outsider'));
insert into cur_ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.cid('academy');
insert into cur_ids(name,id) select 'other-year',id from public.academic_years where academy_id=pg_temp.cid('other-academy');
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
  (pg_temp.cid('academy'),pg_temp.cid('owner'),'owner',pg_temp.cid('owner')),
  (pg_temp.cid('academy'),pg_temp.cid('admin'),'admin',pg_temp.cid('owner')),
  (pg_temp.cid('academy'),pg_temp.cid('instructor'),'instructor',pg_temp.cid('owner')),
  (pg_temp.cid('academy'),pg_temp.cid('instructor-b'),'instructor',pg_temp.cid('owner')),
  (pg_temp.cid('other-academy'),pg_temp.cid('outsider'),'owner',pg_temp.cid('outsider'));
insert into public.academy_levels(academy_id,level_id,sort_order) values(pg_temp.cid('academy'),'secondary-1',0),(pg_temp.cid('other-academy'),'secondary-1',0);
insert into public.academy_tracks(id,academy_id,level_id,name,sort_order) values
  (pg_temp.cid('sci'),pg_temp.cid('academy'),'secondary-1','Science',0),(pg_temp.cid('lit'),pg_temp.cid('academy'),'secondary-1','Literature',1);

-- The existing lesson command still works and places each new lesson at the end of its program root.
select pg_temp.act('owner');
select public.create_content_lesson(pg_temp.cid('academy'),pg_temp.cid('year'),'secondary-1',pg_temp.cid('sci'),pg_temp.cid('seed-sci'),'Seed science');
select public.create_content_lesson(pg_temp.cid('academy'),pg_temp.cid('year'),'secondary-1',pg_temp.cid('lit'),pg_temp.cid('seed-lit'),'Seed literature');
select public.create_content_lesson(pg_temp.cid('academy'),pg_temp.cid('year'),'secondary-1',null,pg_temp.cid('seed-level'),'Seed level');
select pg_temp.act('outsider');
select public.create_content_lesson(pg_temp.cid('other-academy'),pg_temp.cid('other-year'),'secondary-1',null,pg_temp.cid('seed-other'),'Seed other');
insert into cur_ids(name,id) select 'p-'||substr(c.name,6),u.program_id from public.content_lessons u join cur_ids c on c.id=u.id
  where c.name in ('seed-sci','seed-lit','seed-level','seed-other');
select pg_temp.check(count(distinct id)=4,'four distinct programs') from cur_ids where name like 'p-%';
-- A section in academy B, used for cross-academy parents below.
select public.create_curriculum_section(pg_temp.cid('other-academy'),pg_temp.cid('p-other'),1,pg_temp.cid('foreign-section'),'Foreign',null,null);

grant usage on schema public,auth to authenticated;
set local role authenticated;
select pg_temp.act('owner');
select pg_temp.check(pg_temp.read('p-sci')->>'programId'=pg_temp.cid('p-sci')::text,'the read names its program');
select pg_temp.check(pg_temp.shape('p-sci')='seed-sci' and pg_temp.rev('p-sci')=1,'a legacy-created lesson is placed at the root and bumps the revision');

-- Mixed sibling order: sections and lessons interleave at the root and inside sections; empty sections show.
select pg_temp.check(pg_temp.section('p-sci','unit1','  Unit 1 ',null,null)=2,'creating a section returns the next revision');
select pg_temp.check(pg_temp.shape('p-sci')='seed-sci,unit1[]','an empty section is listed after existing rows');
select pg_temp.check((select name='Unit 1' from public.content_curriculum_sections where id=pg_temp.cid('unit1')),'section names are trimmed');
select pg_temp.lesson('p-sci','l1','Lesson one','unit1',null);
select pg_temp.check(pg_temp.shape('p-sci')='seed-sci,unit1[l1]','a draft is created at a location');
select pg_temp.check((select state='draft' and program_id=pg_temp.cid('p-sci') and created_by=pg_temp.cid('owner') and draft->>'title'='Lesson one'
  from public.content_lessons where id=pg_temp.cid('l1')),'the created lesson is a draft in the named program');
select pg_temp.section('p-sci','unit2','Unit 2','unit1',0);
select pg_temp.lesson('p-sci','l2','Lesson two',null,0);
select pg_temp.check(pg_temp.shape('p-sci')='l2,seed-sci,unit1[unit2[],l1]','sections and lessons interleave in authored order');

-- Retrying a create with the same id is a no-op that returns the current revision.
select pg_temp.check(pg_temp.section('p-sci','unit2','Unit 2','unit1',0,pg_temp.rev('p-sci')-1)=pg_temp.rev('p-sci')
  and pg_temp.shape('p-sci')='l2,seed-sci,unit1[unit2[],l1]','a create retry changes nothing');

-- Reorder and move; a moved section carries its descendants; positions stay dense.
select pg_temp.mv('p-sci','lesson','seed-sci',null,0);
select pg_temp.check(pg_temp.shape('p-sci')='seed-sci,l2,unit1[unit2[],l1]','reorder within the root');
select pg_temp.mv('p-sci','lesson','l1','unit2',0);
select pg_temp.mv('p-sci','lesson','l2','unit1',1);
select pg_temp.check(pg_temp.shape('p-sci')='seed-sci,unit1[unit2[l1],l2]','lessons move into nested sections at an index');
select pg_temp.mv('p-sci','section','unit2',null,null);
select pg_temp.check(pg_temp.shape('p-sci')='seed-sci,unit1[l2],unit2[l1]','a moved section carries its descendants');
select pg_temp.mv('p-sci','section','unit2','unit1',0);
select pg_temp.mv('p-sci','lesson','l2','unit1',1);
select pg_temp.check(pg_temp.shape('p-sci')='seed-sci,unit1[unit2[l1],l2]','moving to the current place is allowed');
select pg_temp.check(not exists(select 1 from (select array_agg(position order by position) p,count(*) n from public.content_curriculum_placements
  where program_id=pg_temp.cid('p-sci') group by parent_section_id) s where s.p<>array(select generate_series(0,s.n::integer-1))),'sibling positions are dense');

-- Section artwork: managers or the section's creator, through a revision-checked command; null artwork clears both.
reset role;
create function pg_temp.art(program text,section text,artwork text,color text,expected integer default null) returns integer language sql as $$
  select (public.set_curriculum_section_artwork(pg_temp.cid('academy'),pg_temp.cid(program),coalesce(expected,pg_temp.rev(program)),pg_temp.cid(section),artwork,color)->>'revision')::integer
$$;
set local role authenticated;
select pg_temp.act('owner');
select pg_temp.check((select artwork is null and artwork_color is null from public.content_curriculum_sections where id=pg_temp.cid('unit1')),'sections start without artwork');
do $$ declare before integer:=pg_temp.rev('p-sci'); begin
  perform pg_temp.check(pg_temp.art('p-sci','unit1','physics/atom','#2f6fe0')=before+1,'setting artwork advances the revision');
  perform pg_temp.check((select artwork='physics/atom' and artwork_color='#2f6fe0' from public.content_curriculum_sections where id=pg_temp.cid('unit1')),'section artwork and color are stored');
end $$;
select pg_temp.act('instructor-b');
select pg_temp.fails_with($q$select pg_temp.art('p-sci','unit1','physics/orbit',null)$q$,'forbidden');
select pg_temp.act('outsider');
select pg_temp.fails_with($q$select pg_temp.art('p-sci','unit1','physics/orbit',null,1)$q$,'');
select pg_temp.act('admin');
select pg_temp.check(pg_temp.art('p-sci','unit1','physics/orbit',null)>0,'managers change any section''s artwork');
select pg_temp.check((select artwork='physics/orbit' and artwork_color is null from public.content_curriculum_sections where id=pg_temp.cid('unit1')),'null keeps the artwork''s own color');
select pg_temp.fails_with($q$select pg_temp.art('p-sci','unit1',null,'#2f6fe0')$q$,'validation');
select pg_temp.fails_with($q$select pg_temp.art('p-sci','unit1','Physics/Atom',null)$q$,'validation');
select pg_temp.fails_with($q$select pg_temp.art('p-sci','unit1','physics/atom','#2F6FE0')$q$,'validation');
select pg_temp.fails_with($q$select pg_temp.art('p-sci','unit1','physics/atom',null,pg_temp.rev('p-sci')-1)$q$,'curriculum_conflict');
select pg_temp.act('owner');
select pg_temp.check(pg_temp.art('p-sci','unit1',null,null)>0,'null artwork clears the section''s artwork (revision)');
select pg_temp.check((select artwork is null and artwork_color is null from public.content_curriculum_sections where id=pg_temp.cid('unit1')),'null artwork clears the section''s artwork');
reset role;
do $$ begin
  begin
    update public.content_curriculum_sections set artwork_color='#2f6fe0' where id=pg_temp.cid('unit1');
    raise exception 'Curriculum assertion: a color without artwork was stored';
  exception when check_violation then null;
  end;
end $$;
set local role authenticated;
select pg_temp.act('owner');

-- Lesson artwork: lesson editing rights; null follows the sections again; no curriculum revision or lesson version change.
reset role;
create temporary table lesson_art_before as select (select version from public.content_lessons where id=pg_temp.cid('l1')) v, pg_temp.rev('p-sci') r;
grant select on lesson_art_before to authenticated;
set local role authenticated;
select pg_temp.act('owner');
select public.set_content_lesson_artwork(pg_temp.cid('academy'),pg_temp.cid('l1'),'coding/python','#2f6fe0');
select pg_temp.check((select artwork='coding/python' and artwork_color='#2f6fe0' and version=(select v from lesson_art_before) from public.content_lessons where id=pg_temp.cid('l1'))
  and pg_temp.rev('p-sci')=(select r from lesson_art_before),'lesson artwork is stored without a version or revision change');
select pg_temp.act('instructor-b');
select pg_temp.fails_with($q$select public.set_content_lesson_artwork(pg_temp.cid('academy'),pg_temp.cid('l1'),'physics/atom',null)$q$,'forbidden');
select pg_temp.act('outsider');
select pg_temp.fails_with($q$select public.set_content_lesson_artwork(pg_temp.cid('academy'),pg_temp.cid('l1'),'physics/atom',null)$q$,'');
select pg_temp.act('owner');
select pg_temp.fails_with($q$select public.set_content_lesson_artwork(pg_temp.cid('academy'),pg_temp.cid('l1'),null,'#2f6fe0')$q$,'validation');
select pg_temp.fails_with($q$select public.set_content_lesson_artwork(pg_temp.cid('academy'),pg_temp.cid('l1'),'Coding/Python',null)$q$,'validation');
select public.set_content_lesson_artwork(pg_temp.cid('academy'),pg_temp.cid('l1'),null,null);
select pg_temp.check((select artwork is null and artwork_color is null from public.content_lessons where id=pg_temp.cid('l1')),'null lesson artwork follows the sections again');

-- Cycles, stale revisions and invalid input fail without changing order or revision.
reset role;
create temporary table snapshot as select pg_temp.shape('p-sci') shape,pg_temp.rev('p-sci') rev;
grant select on snapshot to authenticated;
set local role authenticated;
select pg_temp.fails_with($q$select pg_temp.mv('p-sci','section','unit1','unit2',0)$q$,'curriculum_cycle');
select pg_temp.fails_with($q$select pg_temp.mv('p-sci','section','unit1','unit1',0)$q$,'curriculum_cycle');
select pg_temp.fails_with($q$select pg_temp.mv('p-sci','lesson','l1',null,0,pg_temp.rev('p-sci')-1)$q$,'curriculum_conflict');
select pg_temp.fails_with($q$select pg_temp.section('p-sci','bad-section','Late',null,null,pg_temp.rev('p-sci')-1)$q$,'curriculum_conflict');
select pg_temp.fails_with($q$select pg_temp.mv('p-sci','lesson','l1',null,4)$q$,'validation');
select pg_temp.fails_with($q$select pg_temp.mv('p-sci','lesson','l1',null,-1)$q$,'validation');
select pg_temp.fails_with($q$select pg_temp.mv('p-sci','unit','l1',null,0)$q$,'validation');
select pg_temp.fails_with($q$select pg_temp.mv('p-sci','section','l1',null,0)$q$,'not_found');
select pg_temp.fails_with($q$select pg_temp.section('p-sci','bad-section','   ',null,null)$q$,'validation');
select pg_temp.fails_with($q$select pg_temp.lesson('p-sci','bad-lesson','  ',null,null)$q$,'validation');
select pg_temp.fails_with($q$select pg_temp.lesson('p-sci','bad-lesson','Too far',null,9)$q$,'validation');
select pg_temp.check((select shape=pg_temp.shape('p-sci') and rev=pg_temp.rev('p-sci') from snapshot),'rejected commands change nothing');

-- Cross-program and cross-academy placement is denied; a failed create leaves no lesson behind.
select pg_temp.section('p-lit','lit-section','Literature unit',null,null);
select pg_temp.fails_with($q$select pg_temp.mv('p-lit','lesson','l1',null,0)$q$,'not_found');
select pg_temp.fails_with($q$select pg_temp.mv('p-sci','lesson','l1','lit-section',0)$q$,'not_found');
select pg_temp.fails_with($q$select pg_temp.mv('p-sci','section','lit-section',null,0)$q$,'not_found');
select pg_temp.fails_with($q$select pg_temp.mv('p-sci','lesson','seed-level',null,0)$q$,'not_found');
select pg_temp.fails_with($q$select pg_temp.lesson('p-sci','bad-lesson','Wrong parent','lit-section',null)$q$,'not_found');
select pg_temp.fails_with($q$select pg_temp.lesson('p-sci','bad-lesson','Foreign parent','foreign-section',null)$q$,'not_found');
select pg_temp.fails_with($q$select pg_temp.mv('p-sci','lesson','seed-other',null,0)$q$,'not_found');
select pg_temp.fails_with($q$select pg_temp.read('p-other')$q$,'not_found');
select pg_temp.fails_with($q$select pg_temp.mv('p-other','lesson','seed-other',null,0)$q$,'not_found');
select pg_temp.fails_with(format('select public.get_content_curriculum(%L,%L)',pg_temp.cid('other-academy'),pg_temp.cid('p-other')),'forbidden');
select pg_temp.check((select shape=pg_temp.shape('p-sci') and rev=pg_temp.rev('p-sci') from snapshot),'cross-scope attempts change nothing');
select pg_temp.check(pg_temp.shape('p-lit')='seed-lit,lit-section[]','each program owns its own tree');
select pg_temp.act('outsider');
select pg_temp.fails_with($q$select pg_temp.read('p-sci')$q$,'forbidden');
select pg_temp.fails_with($q$select pg_temp.mv('p-sci','lesson','l1',null,0,1)$q$,'forbidden');
select pg_temp.check(not exists(select 1 from public.content_curriculum_placements where academy_id=pg_temp.cid('academy')),'other academies cannot read placements');
select pg_temp.act('stranger');
select pg_temp.fails_with($q$select pg_temp.read('p-sci')$q$,'forbidden');
select pg_temp.fails_with($q$select pg_temp.section('p-sci','bad-section','Nope',null,null,1)$q$,'forbidden');
select pg_temp.check(not exists(select 1 from public.content_curriculum_sections),'non-staff cannot read sections');
reset role;
select pg_temp.check(not exists(select 1 from public.content_lessons where id in (pg_temp.cid('bad-lesson'))) and not exists(select 1 from public.content_curriculum_sections where id=pg_temp.cid('bad-section')),'failed creates are atomic');

-- Staff permissions follow lesson editing: instructors place their own lessons only.
set local role authenticated;
select pg_temp.act('instructor');
select pg_temp.lesson('p-sci','own','Instructor lesson',null,null);
select pg_temp.mv('p-sci','lesson','own','unit1',0);
select pg_temp.check(pg_temp.shape('p-sci')='seed-sci,unit1[own,unit2[l1],l2]','instructors create and move their own drafts');
select pg_temp.fails_with($q$select pg_temp.mv('p-sci','lesson','l1',null,0)$q$,'forbidden');
select pg_temp.check(jsonb_array_length(pg_temp.read('p-sci')->'items')=6,'instructors read the whole staff tree');
select pg_temp.act('instructor-b');
select pg_temp.fails_with($q$select pg_temp.mv('p-sci','lesson','own',null,0)$q$,'forbidden');
select pg_temp.act('admin');
select pg_temp.mv('p-sci','lesson','own',null,null);
select pg_temp.check(pg_temp.shape('p-sci')='seed-sci,unit1[unit2[l1],l2],own','managers move academy lessons');

-- Section settings and optional reviews are manager-owned and revisioned; planned dates are private draft metadata.
create function pg_temp.item(program text,item text) returns jsonb language sql as $$
  select i from jsonb_array_elements(pg_temp.read(program)->'items') i where (i->>'id')::uuid=pg_temp.cid(item)
$$;
select pg_temp.check((pg_temp.item('p-sci','unit1')->>'requireLessonOrder')::boolean,'new sections require lesson order by default');
select pg_temp.act('instructor');
select pg_temp.fails_with(format('select public.update_curriculum_section(%L,%L,%s,%L,null,false)',pg_temp.cid('academy'),pg_temp.cid('p-sci'),pg_temp.rev('p-sci'),pg_temp.cid('unit1')),'forbidden');
select pg_temp.fails_with(format('select public.update_curriculum_section(%L,%L,%s,%L,%L,null)',pg_temp.cid('academy'),pg_temp.cid('p-sci'),pg_temp.rev('p-sci'),pg_temp.cid('unit1'),'Mine'),'forbidden');
select pg_temp.fails_with(format('select public.set_curriculum_optional_review(%L,%L,%s,%L,true)',pg_temp.cid('academy'),pg_temp.cid('p-sci'),pg_temp.rev('p-sci'),pg_temp.cid('own')),'forbidden');
select public.set_content_lesson_planned_date(pg_temp.cid('academy'),pg_temp.cid('own'),'2031-01-15');
select pg_temp.fails_with(format('select public.set_content_lesson_planned_date(%L,%L,%L)',pg_temp.cid('academy'),pg_temp.cid('l1'),'2031-01-15'),'forbidden');
select pg_temp.check(pg_temp.item('p-sci','own')->>'plannedPublicationDate'='2031-01-15','editors plan their drafts');
select pg_temp.act('admin');
do $$ declare returned_revision integer; begin
  select (public.update_curriculum_section(pg_temp.cid('academy'),pg_temp.cid('p-sci'),pg_temp.rev('p-sci'),pg_temp.cid('unit1'),'  Unit one ',true)->>'revision')::integer into returned_revision;
  perform pg_temp.check(returned_revision=pg_temp.rev('p-sci'),'a section change returns the new revision');
end $$;
select pg_temp.check(pg_temp.item('p-sci','unit1')->>'name'='Unit one' and (pg_temp.item('p-sci','unit1')->>'requireLessonOrder')::boolean,'managers rename and require order');
select public.set_curriculum_optional_review(pg_temp.cid('academy'),pg_temp.cid('p-sci'),pg_temp.rev('p-sci'),pg_temp.cid('l2'),true);
select pg_temp.check((pg_temp.item('p-sci','l2')->>'optionalReview')::boolean and not (pg_temp.item('p-sci','l1')->>'optionalReview')::boolean,'a lesson becomes an optional review');
select pg_temp.fails_with(format('select public.set_curriculum_optional_review(%L,%L,%s,%L,false)',pg_temp.cid('academy'),pg_temp.cid('p-sci'),pg_temp.rev('p-sci')-1,pg_temp.cid('l2')),'curriculum_conflict');
select pg_temp.fails_with(format('select public.set_curriculum_optional_review(%L,%L,%s,%L,true)',pg_temp.cid('academy'),pg_temp.cid('p-sci'),pg_temp.rev('p-sci'),pg_temp.cid('unit2')),'not_found');
select pg_temp.fails_with(format('select public.update_curriculum_section(%L,%L,%s,%L,%L,null)',pg_temp.cid('academy'),pg_temp.cid('p-sci'),pg_temp.rev('p-sci'),pg_temp.cid('unit1'),'  '),'validation');
select pg_temp.fails_with(format('select public.update_curriculum_section(%L,%L,%s,%L,%L,null)',pg_temp.cid('academy'),pg_temp.cid('p-sci'),pg_temp.rev('p-sci'),pg_temp.cid('lit-section'),'Elsewhere'),'not_found');
select pg_temp.check(pg_temp.shape('p-sci')='seed-sci,unit1[unit2[l1],l2],own','settings leave the order alone');
select pg_temp.check((public.open_content_program(pg_temp.cid('academy'),pg_temp.cid('year'),'secondary-1',pg_temp.cid('sci'))->>'programId')::uuid=pg_temp.cid('p-sci')
  and (public.open_content_program(pg_temp.cid('academy'),pg_temp.cid('year'),'secondary-1',pg_temp.cid('sci'))->>'revision')::integer=pg_temp.rev('p-sci'),'opening a program finds the one lessons use');
select pg_temp.act('stranger');
select pg_temp.fails_with(format('select public.open_content_program(%L,%L,%L,null)',pg_temp.cid('academy'),pg_temp.cid('year'),'secondary-1'),'forbidden');
select pg_temp.act('admin');
reset role;
savepoint first_publication;
update public.content_lessons set published_revision=1 where id=pg_temp.cid('own');
select pg_temp.check((select planned_publication_date is null from public.content_lessons where id=pg_temp.cid('own')),'first publication clears the planned date');
set local role authenticated;
select pg_temp.act('instructor');
select pg_temp.fails_with(format('select public.set_content_lesson_planned_date(%L,%L,%L)',pg_temp.cid('academy'),pg_temp.cid('own'),'2031-02-01'),'validation');
reset role;
rollback to savepoint first_publication;
set local role authenticated;
select pg_temp.act('admin');

-- Placement invariants hold at the table boundary too.
reset role;
select pg_temp.fails_with(format('insert into public.content_curriculum_placements(academy_id,program_id,lesson_id,parent_section_id,position) values(%L,%L,%L,null,9)',
  pg_temp.cid('academy'),pg_temp.cid('p-sci'),pg_temp.cid('seed-lit')),'');
select pg_temp.fails_with(format('update public.content_curriculum_placements set parent_section_id=%L where lesson_id=%L',
  pg_temp.cid('lit-section'),pg_temp.cid('l1')),'');
select pg_temp.fails_with(format('update public.content_curriculum_placements set parent_section_id=%L where section_id=%L',
  pg_temp.cid('unit2'),pg_temp.cid('unit1')),'');
select pg_temp.fails_with(format('insert into public.content_curriculum_placements(academy_id,program_id,lesson_id,section_id,parent_section_id,position) values(%L,%L,%L,%L,null,9)',
  pg_temp.cid('academy'),pg_temp.cid('p-sci'),pg_temp.cid('l2'),pg_temp.cid('unit2')),'');
select pg_temp.check(not exists(select 1 from public.content_lessons u where u.academy_id in (pg_temp.cid('academy'),pg_temp.cid('other-academy'))
  and (select count(*) from public.content_curriculum_placements p where p.lesson_id=u.id and p.program_id=u.program_id)<>1),'every lesson has exactly one placement in its own program');

-- Two equal titles must remain distinct after the track curriculum moves to the grade-wide program.
insert into cur_ids(name) values('existing-science'),('q-program'),('q-lesson');
-- Question bank questions saved for the track program, one program-level and one linked to a lesson.
insert into public.question_bank_questions(academy_id,id,program_id,lesson_id,created_by,payload)
  select pg_temp.cid('academy'),pg_temp.cid(q),pg_temp.cid('p-sci'),case when q='q-lesson' then pg_temp.cid('l1') end,pg_temp.cid('owner'),
    jsonb_build_object('prompt','Track question','choices','[]'::jsonb,'visuals','[]'::jsonb,'source','{}'::jsonb)
  from unnest(array['q-program','q-lesson']) q;
create temporary table versions_before as select id,version from public.content_lessons where program_id=pg_temp.cid('p-sci');
set local role authenticated;
select pg_temp.act('owner');
select pg_temp.section('p-level','existing-science','Science',null,null);

select pg_temp.act('owner');
select pg_temp.check((select public.maintain_academy_offering(pg_temp.cid('academy'),c,(p->>'revision')::bigint,p->>'fingerprint',gen_random_uuid())->>'outcome'='committed'
  from (select c,public.preview_offering_change(pg_temp.cid('academy'),c) p from (select jsonb_build_object('operation','remove_track','levelId','secondary-1','trackId',pg_temp.cid('sci')) c) x) y),'the track is removed');
reset role;
insert into cur_ids(name,id)
select 'retired-science', parent_section_id from public.content_curriculum_placements
where lesson_id=pg_temp.cid('seed-sci') and program_id=pg_temp.cid('p-level');
set local role authenticated;
select pg_temp.check(pg_temp.cid('retired-science')<>pg_temp.cid('existing-science'),'track removal creates a separate section');
select pg_temp.check(pg_temp.shape_of(pg_temp.read('p-level'),pg_temp.cid('retired-science'))='seed-sci,unit1[unit2[l1],l2],own','track retirement preserves the ordered nested tree');
select pg_temp.check((select count(*)=4 from public.content_lessons where program_id=pg_temp.cid('p-level')
  and id in (pg_temp.cid('own'),pg_temp.cid('seed-sci'),pg_temp.cid('l1'),pg_temp.cid('l2'))),'all four lessons keep their identities in the grade-wide program');
select pg_temp.check(pg_temp.shape('p-level')='seed-level,existing-science[],retired-science[seed-sci,unit1[unit2[l1],l2],own]'
  and (pg_temp.item('p-level','unit1')->>'requireLessonOrder')::boolean and (pg_temp.item('p-level','l2')->>'optionalReview')::boolean,'the track tree joins the grade root last with its settings');
reset role;
select pg_temp.check((select original_track_name='Science' and curriculum_revision>0 from public.content_programs where id=pg_temp.cid('p-sci'))
  and not exists(select 1 from public.content_curriculum_placements where program_id=pg_temp.cid('p-sci')),'the emptied track program keeps its history');
select pg_temp.check((select name='Science' from public.content_curriculum_sections where id=pg_temp.cid('retired-science')),'the new section is named after the track');
select pg_temp.check((select count(*)=4 and bool_and(l.version=b.version+1) from public.content_lessons l join versions_before b using (id)),
  'a live track removal gives each moved draft one version change');
select pg_temp.check((select count(*)=2 and bool_and(program_id=pg_temp.cid('p-sci')) from public.question_bank_questions where id in (pg_temp.cid('q-program'),pg_temp.cid('q-lesson')))
  and (select lesson_id=pg_temp.cid('l1') from public.question_bank_questions where id=pg_temp.cid('q-lesson')),'question bank questions keep their saved program and lesson');
set local role authenticated;
select pg_temp.act('owner');
select pg_temp.check(pg_temp.shape_of(pg_temp.read('p-level'),pg_temp.cid('existing-science'))='','existing section remains empty');
select pg_temp.mv('p-level','lesson','own','retired-science',0);
select pg_temp.check(pg_temp.shape_of(pg_temp.read('p-level'),pg_temp.cid('retired-science'))='own,seed-sci,unit1[unit2[l1],l2]','migrated placements remain editable');

-- A closed year is read-only.
reset role;
update public.academic_years set closed_at=now() where id=pg_temp.cid('year');
set local role authenticated;
select pg_temp.act('owner');
select pg_temp.fails_with($q$select pg_temp.mv('p-level','lesson','own',null,1)$q$,'year_closed');
select pg_temp.fails_with($q$select pg_temp.section('p-level','bad-section','Closed',null,null)$q$,'year_closed');
select pg_temp.check(pg_temp.shape_of(pg_temp.read('p-level'),pg_temp.cid('retired-science'))='own,seed-sci,unit1[unit2[l1],l2]','closed-year curricula stay readable');
reset role;
rollback;
select 'Curriculum placement passed' as result;
