-- Student Home and ID reads (migration 20261227120000): grants; one card per connected academy with
-- the code the attendance scanner would accept (codes enabled, unretired, record not archived), never
-- another academy's or student's; the card survives suspension; closed years and unconnected or staff
-- callers read nothing. Curriculum units follow My lessons eligibility (held access, own track) and
-- need learning access. Disposable GitHub Actions database only; all fixtures roll back.
begin;
update edra_private.offering_release set enabled=true;

create function public.edra_test_start_fixture_year() returns trigger language plpgsql as $fixture$
begin
  new.student_learning_started_at := coalesce(new.student_learning_started_at, now());
  new.student_learning_start_source := coalesce(new.student_learning_start_source, 'legacy');
  return new;
end $fixture$;
create trigger edra_test_fixture_year_started before insert on public.academic_years
for each row execute function public.edra_test_start_fixture_year();

create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Student home check failed: %', label; end if; end $$;
create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected rejection: %', expected using errcode = 'XX001';
exception when sqlstate 'XX001' then raise;
  when others then if position(expected in sqlerrm) = 0 then raise exception 'Expected %, got %', expected, sqlerrm; end if;
end $$;
create temporary table ids(name text primary key, id uuid not null default gen_random_uuid());
insert into ids(name) values ('owner'),('owner-b'),('student1'),('student2'),('outsider'),('academy'),('other'),('group'),('group-b'),
  ('lesson-held'),('lesson-unheld'),('lesson-root'),('unit-held'),('unit-unheld');
grant select on pg_temp.ids to authenticated;
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.ids where name=label $$;
create function pg_temp.act(label text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims','',true);
  perform set_config('edra.verified_session','',true);
  perform set_config('request.jwt.claim.sub',coalesce(pg_temp.id(label)::text,''),true);
end $$;
create function pg_temp.profile(label text) returns uuid language sql as $$
  select r.academy_student_profile_id from public.annual_student_records r where r.id = pg_temp.id(label)
$$;
create function pg_temp.card(academy text) returns jsonb language sql as $$
  select e from jsonb_array_elements(public.list_my_student_cards()) e where e#>>'{academy,id}' = pg_temp.id(academy)::text
$$;
create function pg_temp.units() returns uuid[] language sql as $$
  select coalesce(array_agg((e->>'id')::uuid order by e->>'id'), '{}') from jsonb_array_elements(public.list_my_curriculum_units(pg_temp.id('academy'))) e
$$;

do $$
begin
  if has_function_privilege('anon', 'public.list_my_student_cards()', 'execute')
    or not has_function_privilege('authenticated', 'public.list_my_student_cards()', 'execute')
    or has_function_privilege('anon', 'public.list_my_curriculum_units(uuid)', 'execute')
    or not has_function_privilege('authenticated', 'public.list_my_curriculum_units(uuid)', 'execute')
    or has_function_privilege('authenticated', 'edra_private.my_scannable_code(uuid)', 'execute')
    or has_function_privilege('anon', 'edra_private.my_scannable_code(uuid)', 'execute') then
    raise exception 'Student home check failed: grants';
  end if;
end $$;

-- student1: r1 in academy (codes on) and rb in other (codes off). student2: r2 in academy. outsider: none.
insert into auth.users(id) select id from ids where name in ('owner','owner-b','student1','student2','outsider');
insert into public.academies(id,name,slug,icon,subject,created_by) values
 (pg_temp.id('academy'),'Home fixture','home-'||pg_temp.id('academy'),'school','Math',pg_temp.id('owner')),
 (pg_temp.id('other'),'Other home fixture','home-'||pg_temp.id('other'),'school','Math',pg_temp.id('owner-b'));
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
 (pg_temp.id('academy'),pg_temp.id('owner'),'owner',pg_temp.id('owner')),
 (pg_temp.id('other'),pg_temp.id('owner-b'),'owner',pg_temp.id('owner-b'));
insert into ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.id('academy');
insert into ids(name,id) select 'other-year',id from public.academic_years where academy_id=pg_temp.id('other');
insert into public.academy_levels(academy_id,level_id,sort_order) values(pg_temp.id('academy'),'preparatory-3',9),(pg_temp.id('other'),'preparatory-3',9);
insert into public.groups(id,academy_id,academic_year_id,level_id,track_id,name) values
 (pg_temp.id('group'),pg_temp.id('academy'),pg_temp.id('year'),'preparatory-3',null,'Nine A'),
 (pg_temp.id('group-b'),pg_temp.id('other'),pg_temp.id('other-year'),'preparatory-3',null,'Other Nine');

select pg_temp.act('owner');
set local role authenticated;
select set_config('test.r1', id::text, true) from public.create_student_record(pg_temp.id('academy'),pg_temp.id('year'),'Amal Home','01012370001','01112223333','preparatory-3',null,pg_temp.id('group'),'in_person');
select set_config('test.r2', id::text, true) from public.create_student_record(pg_temp.id('academy'),pg_temp.id('year'),'Basma Home','01012370002','01112223333','preparatory-3',null,null,'online_only');
select public.save_student_code_settings(pg_temp.id('academy'), 0, true, '####', '[]');
select public.change_student_code(pg_temp.id('academy'), current_setting('test.r1')::uuid, 'assign', '0101', 0, gen_random_uuid());
select public.change_student_code(pg_temp.id('academy'), current_setting('test.r2')::uuid, 'assign', '0102', 0, gen_random_uuid());
reset role;
select pg_temp.act('owner-b');
set local role authenticated;
select set_config('test.rb', id::text, true) from public.create_student_record(pg_temp.id('other'),pg_temp.id('other-year'),'Amal Other','01012370009','01112223333','preparatory-3',null,pg_temp.id('group-b'),'in_person');
reset role;
insert into ids(name,id) values ('r1',current_setting('test.r1')::uuid),('r2',current_setting('test.r2')::uuid),('rb',current_setting('test.rb')::uuid);
update public.academy_student_profiles set user_id = pg_temp.id('student1'), linked_at = now() where id in (pg_temp.profile('r1'), pg_temp.profile('rb'));
update public.academy_student_profiles set user_id = pg_temp.id('student2'), linked_at = now() where id = pg_temp.profile('r2');

-- Each card is the caller's own: identity, placement and the scanner-valid code of that academy only.
select pg_temp.act('student1');
set local role authenticated;
do $$
declare mine jsonb := pg_temp.card('academy'); other jsonb := pg_temp.card('other');
begin
  perform pg_temp.check(jsonb_array_length(public.list_my_student_cards()) = 2, 'one card per connected academy');
  perform pg_temp.check(mine->>'studentCode' = '0101', 'own current code');
  perform pg_temp.check(mine->>'access' = 'active' and (mine->>'startYear') is not null, 'access and year');
  perform pg_temp.check(mine#>>'{record,fullName}' = 'Amal Home' and mine#>>'{record,levelName}' = 'Third Preparatory'
    and mine#>>'{record,groupName}' = 'Nine A' and mine#>>'{record,participationType}' = 'in_person', 'record placement');
  perform pg_temp.check(mine#>>'{academy,bannerArtwork}' is not null, 'academy artwork');
  perform pg_temp.check(other->'studentCode' = 'null'::jsonb, 'codes off in the other academy: no code');
  perform pg_temp.check(other#>>'{record,fullName}' = 'Amal Other', 'other academy keeps its own record name');
  perform pg_temp.check(position('0102' in public.list_my_student_cards()::text) = 0, 'another student''s code never appears');
end $$;
reset role;

-- Unconnected and staff accounts have no cards.
select pg_temp.act('outsider');
set local role authenticated;
select pg_temp.check(public.list_my_student_cards() = '[]'::jsonb, 'unconnected reads nothing');
select pg_temp.expect_error($s$ select public.list_my_curriculum_units(pg_temp.id('academy')) $s$, 'student_unavailable');
reset role;
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.check(public.list_my_student_cards() = '[]'::jsonb, 'staff membership is not a student card');
reset role;

-- Curriculum: unit-held contains a held lesson, unit-unheld a lesson without access, lesson-root sits at the root.
select pg_temp.act('owner');
do $$ declare label text; asset_id uuid; begin
  foreach label in array array['lesson-held','lesson-unheld','lesson-root'] loop
    perform public.create_content_lesson(pg_temp.id('academy'),pg_temp.id('year'),'preparatory-3',null,pg_temp.id(label),'Lesson '||label);
    asset_id:=gen_random_uuid();
    insert into public.content_assets(id,academy_id,lesson_id,created_by,kind,name,mime_type,status,playback_id,duration_seconds)
      values(asset_id,pg_temp.id('academy'),pg_temp.id(label),pg_temp.id('owner'),'video','Video','video/mp4','ready','test-playback',100);
    perform public.save_content_lesson(pg_temp.id('academy'),pg_temp.id(label),1,jsonb_build_object('title','Lesson '||label,'description','','accessDays',7,
      'items',jsonb_build_array(jsonb_build_object('id',asset_id,'kind','explanation','title','Explanation','assetId',asset_id))));
    perform public.change_content_lesson(pg_temp.id('academy'),pg_temp.id(label),2,'publish');
  end loop;
end $$;
insert into ids(name,id) select 'program',u.program_id from public.content_lessons u where u.id=pg_temp.id('lesson-held');
create function pg_temp.rev() returns integer language sql as $$
  select (public.get_content_curriculum(pg_temp.id('academy'),pg_temp.id('program'))->>'revision')::integer
$$;
select public.create_curriculum_section(pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),pg_temp.id('unit-held'),'Held unit',null,0);
select public.create_curriculum_section(pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),pg_temp.id('unit-unheld'),'Unheld unit',null,1);
select public.move_curriculum_item(pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),'lesson',pg_temp.id('lesson-held'),pg_temp.id('unit-held'),0);
select public.move_curriculum_item(pg_temp.id('academy'),pg_temp.id('program'),pg_temp.rev(),'lesson',pg_temp.id('lesson-unheld'),pg_temp.id('unit-unheld'),0);
select public.issue_content_access(pg_temp.id('academy'),pg_temp.id('lesson-held'),pg_temp.id('r1'),gen_random_uuid());
select public.issue_content_access(pg_temp.id('academy'),pg_temp.id('lesson-root'),pg_temp.id('r1'),gen_random_uuid());

select pg_temp.act('student1');
set local role authenticated;
select pg_temp.check(pg_temp.units() = array[pg_temp.id('unit-held')], 'only units holding My lessons, never root lessons or unheld units');
select pg_temp.check(public.list_my_curriculum_units(pg_temp.id('academy'))->0->>'name' = 'Held unit', 'unit name');
select pg_temp.check(public.list_my_curriculum_units(pg_temp.id('other')) = '[]'::jsonb, 'other connected academy does not leak units');
select pg_temp.expect_error($s$ select public.list_my_curriculum_units(null) $s$, 'validation');
reset role;
select pg_temp.act('student2');
set local role authenticated;
select pg_temp.check(pg_temp.units() = '{}', 'another student without access sees no units');
select pg_temp.expect_error($s$ select public.list_my_curriculum_units(pg_temp.id('other')) $s$, 'student_unavailable');
reset role;

-- Suspension keeps the card and its code but closes the curriculum.
update public.academy_student_profiles set access_suspended_at = now() where id = pg_temp.profile('r1');
select pg_temp.act('student1');
set local role authenticated;
select pg_temp.check(pg_temp.card('academy')->>'access' = 'suspended' and pg_temp.card('academy')->>'studentCode' = '0101', 'card kept during suspension');
select pg_temp.check(pg_temp.card('other')->>'access' = 'active', 'other academy unaffected');
select pg_temp.expect_error($s$ select public.list_my_curriculum_units(pg_temp.id('academy')) $s$, 'student_unavailable');
reset role;
update public.academy_student_profiles set access_suspended_at = null where id = pg_temp.profile('r1');

-- A retired code or disabled codes leave no code to show.
select pg_temp.act('owner');
set local role authenticated;
select public.change_student_code(pg_temp.id('academy'), pg_temp.id('r1'), 'retire', null, 1, gen_random_uuid());
reset role;
select pg_temp.act('student1');
set local role authenticated;
select pg_temp.check(pg_temp.card('academy')->'studentCode' = 'null'::jsonb, 'retired code is not shown');
reset role;
select pg_temp.act('student2');
set local role authenticated;
select pg_temp.check(pg_temp.card('academy')->>'studentCode' = '0102', 'student2 code before disabling');
reset role;
select set_config('test.codes_version', version::text, true) from public.student_code_settings where academy_id = pg_temp.id('academy');
select pg_temp.act('owner');
set local role authenticated;
select public.save_student_code_settings(pg_temp.id('academy'), current_setting('test.codes_version')::integer, false, '####', '[]');
reset role;
select pg_temp.act('student2');
set local role authenticated;
select pg_temp.check(pg_temp.card('academy')->'studentCode' = 'null'::jsonb, 'disabled codes are not shown');
reset role;

-- An archived record has no scannable code; a closed year leaves only the connection.
update public.annual_student_records set archived_at = now() where id = pg_temp.id('r2');
select pg_temp.act('student2');
set local role authenticated;
select pg_temp.check(pg_temp.card('academy')->'studentCode' = 'null'::jsonb, 'archived record has no code');
reset role;
update public.academic_years set closed_at = now() where id = pg_temp.id('year');
select pg_temp.act('student1');
set local role authenticated;
select pg_temp.check(pg_temp.card('academy')->>'access' = 'no_current_year' and pg_temp.card('academy')->'record' = 'null'::jsonb
  and pg_temp.card('academy')->'studentCode' = 'null'::jsonb, 'closed year is not read');
reset role;

rollback;
