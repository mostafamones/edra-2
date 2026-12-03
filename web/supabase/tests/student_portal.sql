-- Student portal reads: grants; academy access states; own classes from matching schedules and roster
-- sessions with same-day reconciliation; online-only, unconnected and cross-academy callers; assessment
-- dates closed by suspension; finalized own attendance readable during suspension, excluding drafts,
-- Unknown and archived sessions; results scoped to the caller; closed years not read. All fixtures roll back.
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
begin if ok is not true then raise exception 'Student portal check failed: %', label; end if; end $$;
create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected rejection: %', expected using errcode = 'XX001';
exception when sqlstate 'XX001' then raise;
  when others then if sqlerrm not like expected then raise exception 'Expected %, got %', expected, sqlerrm; end if;
end $$;
create temporary table ids(name text primary key, id uuid not null default gen_random_uuid());
insert into ids(name) values ('owner'),('owner-b'),('student1'),('student2'),('student3'),('academy'),('other'),('group'),('group2'),('group-b');
grant select on pg_temp.ids to authenticated;
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.ids where name=label $$;
create function pg_temp.act(label text) returns void language sql as $$ select set_config('request.jwt.claim.sub',coalesce(pg_temp.id(label)::text,''),true) $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Africa/Cairo')::date $$;
create function pg_temp.classes(academy text) returns jsonb language sql as $$
  select public.list_my_classes(pg_temp.id(academy), pg_temp.today(), pg_temp.today() + 6)
$$;
create function pg_temp.profile(label text) returns uuid language sql as $$
  select r.academy_student_profile_id from public.annual_student_records r where r.id = pg_temp.id(label)
$$;

do $$
begin
  if has_function_privilege('anon', 'public.list_my_classes(uuid,date,date)', 'execute')
    or has_function_privilege('anon', 'public.list_my_assessment_dates(uuid,timestamptz,timestamptz)', 'execute')
    or has_function_privilege('anon', 'public.list_my_results(uuid)', 'execute')
    or has_function_privilege('anon', 'public.list_my_attendance(uuid)', 'execute')
    or not has_function_privilege('authenticated', 'public.list_my_classes(uuid,date,date)', 'execute')
    or not has_function_privilege('authenticated', 'public.list_my_assessment_dates(uuid,timestamptz,timestamptz)', 'execute')
    or not has_function_privilege('authenticated', 'public.list_my_results(uuid)', 'execute')
    or not has_function_privilege('authenticated', 'public.list_my_attendance(uuid)', 'execute')
    or has_function_privilege('authenticated', 'edra_private.my_current_record(uuid)', 'execute') then
    raise exception 'Student portal check failed: grants';
  end if;
end $$;

insert into auth.users(id) select id from ids where name in ('owner','owner-b','student1','student2','student3');
insert into public.academies(id,name,slug,icon,subject,created_by) values
 (pg_temp.id('academy'),'Portal fixture','portal-'||pg_temp.id('academy'),'school','Math',pg_temp.id('owner')),
 (pg_temp.id('other'),'Other portal fixture','portal-'||pg_temp.id('other'),'school','Math',pg_temp.id('owner-b'));
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
 (pg_temp.id('academy'),pg_temp.id('owner'),'owner',pg_temp.id('owner')),
 (pg_temp.id('other'),pg_temp.id('owner-b'),'owner',pg_temp.id('owner-b'));
insert into ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.id('academy');
insert into ids(name,id) select 'other-year',id from public.academic_years where academy_id=pg_temp.id('other');
insert into public.academy_levels(academy_id,level_id,sort_order) values(pg_temp.id('academy'),'preparatory-3',9),(pg_temp.id('other'),'preparatory-3',9);
insert into public.groups(id,academy_id,academic_year_id,level_id,track_id,name) values
 (pg_temp.id('group'),pg_temp.id('academy'),pg_temp.id('year'),'preparatory-3',null,'Nine A'),
 (pg_temp.id('group2'),pg_temp.id('academy'),pg_temp.id('year'),'preparatory-3',null,'Nine B'),
 (pg_temp.id('group-b'),pg_temp.id('other'),pg_temp.id('other-year'),'preparatory-3',null,'Other Nine');

select pg_temp.act('owner');
set local role authenticated;
select set_config('test.r1', id::text, true) from public.create_student_record(pg_temp.id('academy'),pg_temp.id('year'),'Amal','01012360001','01112223333','preparatory-3',null,pg_temp.id('group'),'in_person');
select set_config('test.r2', id::text, true) from public.create_student_record(pg_temp.id('academy'),pg_temp.id('year'),'Basma','01012360002','01112223333','preparatory-3',null,pg_temp.id('group'),'online_only');
select set_config('test.r3', id::text, true) from public.create_student_record(pg_temp.id('academy'),pg_temp.id('year'),'Camelia','01012360003','01112223333','preparatory-3',null,pg_temp.id('group2'),'in_person');
-- Every weekday, so any range in the open year has planned occurrences.
select set_config('test.weekly', public.create_schedule(pg_temp.id('academy'),pg_temp.id('year'),'Nine A weekly','recurring','group',pg_temp.id('group'),null,null,true,'Room 1',
  (select jsonb_agg(jsonb_build_object('weekday',d,'startsAt','17:00','endsAt','18:30')) from generate_series(1,7) d),'[]')::text, true);
select public.create_schedule(pg_temp.id('academy'),pg_temp.id('year'),'Nine B weekly','recurring','group',pg_temp.id('group2'),null,null,true,'Room 2',
  (select jsonb_agg(jsonb_build_object('weekday',d,'startsAt','15:00','endsAt','16:00')) from generate_series(1,7) d),'[]');
reset role;
select pg_temp.act('owner-b');
set local role authenticated;
select set_config('test.rb', id::text, true) from public.create_student_record(pg_temp.id('other'),pg_temp.id('other-year'),'Amal','01012360009','01112223333','preparatory-3',null,pg_temp.id('group-b'),'in_person');
select set_config('test.weekly_b', public.create_schedule(pg_temp.id('other'),pg_temp.id('other-year'),'Other weekly','recurring','group',pg_temp.id('group-b'),null,null,true,'Hall',
  (select jsonb_agg(jsonb_build_object('weekday',d,'startsAt','10:00','endsAt','11:00')) from generate_series(1,7) d),'[]')::text, true);
reset role;
insert into ids(name,id) values ('r1',current_setting('test.r1')::uuid),('r2',current_setting('test.r2')::uuid),('r3',current_setting('test.r3')::uuid),('rb',current_setting('test.rb')::uuid);
-- student1 holds r1 (in person) and rb in the other academy; student2 holds r2 (online only); student3 is not connected.
update public.academy_student_profiles set user_id = pg_temp.id('student1'), linked_at = now() where id in (pg_temp.profile('r1'), pg_temp.profile('rb'));
update public.academy_student_profiles set user_id = pg_temp.id('student2'), linked_at = now() where id = pg_temp.profile('r2');
select set_config('test.days', (select count(*) from public.academic_years y, generate_series(pg_temp.today(), pg_temp.today() + 6, interval '1 day') g
  where y.id = pg_temp.id('year') and g::date between y.starts_on and y.ends_on)::text, true);

-- Planned classes follow the in-person record's audience only; other academies stay separate.
select pg_temp.act('student1');
set local role authenticated;
do $$
declare page jsonb := pg_temp.classes('academy');
begin
  perform pg_temp.check(jsonb_array_length(page->'planned') = current_setting('test.days')::int, 'one planned class per day');
  perform pg_temp.check(not exists (select 1 from jsonb_array_elements(page->'planned') e where e->>'title' <> 'Nine A weekly'), 'only the own group schedule');
  perform pg_temp.check(jsonb_array_length(page->'sessions') = 0, 'no sessions yet');
  perform pg_temp.check((select string_agg(e->>'access', ',') from jsonb_array_elements(public.list_my_student_academies()) e) = 'active,active', 'both academies active');
  perform pg_temp.check(not exists (select 1 from jsonb_array_elements(pg_temp.classes('other')->'planned') e where e->>'title' <> 'Other weekly'), 'other academy reads its own schedule');
end $$;
select pg_temp.expect_error($s$ select public.list_my_classes(pg_temp.id('academy'), pg_temp.today(), pg_temp.today() + 43) $s$, 'validation');
select pg_temp.expect_error($s$ select public.list_my_classes(pg_temp.id('academy'), pg_temp.today(), pg_temp.today() - 1) $s$, 'validation');
reset role;

-- Online-only students have no class plans; unconnected accounts read nothing.
select pg_temp.act('student2');
set local role authenticated;
select pg_temp.check(jsonb_array_length(pg_temp.classes('academy')->'planned') = 0, 'online-only has no planned classes');
select pg_temp.check(public.list_my_student_academies()->0->>'participationType' = 'online_only', 'academy list reports online-only participation');
select pg_temp.expect_error($s$ select pg_temp.classes('other') $s$, 'student_unavailable');
reset role;
select pg_temp.act('student3');
set local role authenticated;
select pg_temp.expect_error($s$ select pg_temp.classes('academy') $s$, 'student_unavailable');
select pg_temp.expect_error($s$ select public.list_my_attendance(pg_temp.id('academy')) $s$, 'student_unavailable');
select pg_temp.expect_error($s$ select public.list_my_results(pg_temp.id('academy')) $s$, 'student_unavailable');
select pg_temp.expect_error($s$ select public.list_my_assessment_dates(pg_temp.id('academy'), now(), now() + interval '7 days') $s$, 'student_unavailable');
select pg_temp.check(public.list_my_student_academies() = '[]'::jsonb, 'unconnected lists nothing');
reset role;

-- A started session replaces today's plan and appears once; draft attendance is not official.
select pg_temp.act('owner');
set local role authenticated;
select set_config('test.s1', session_id::text, true) from public.start_session(pg_temp.id('academy'), current_setting('test.weekly')::uuid, gen_random_uuid());
select public.check_in_attendance(pg_temp.id('academy'), current_setting('test.s1')::uuid, pg_temp.id('r1'), gen_random_uuid());
reset role;
select pg_temp.act('student1');
set local role authenticated;
do $$
declare page jsonb := pg_temp.classes('academy');
begin
  perform pg_temp.check(jsonb_array_length(page->'sessions') = 1 and (page->'sessions'->0->>'live')::boolean, 'the live session is listed');
  perform pg_temp.check(not exists (select 1 from jsonb_array_elements(page->'planned') e where (e->>'day')::date = pg_temp.today()), 'today''s plan is replaced');
  perform pg_temp.check(jsonb_array_length(page->'planned') = current_setting('test.days')::int - 1, 'later plans remain');
  perform pg_temp.check(jsonb_array_length(public.list_my_attendance(pg_temp.id('academy'))->'items') = 0, 'draft attendance is not shown');
end $$;
reset role;
select pg_temp.act('student2');
set local role authenticated;
select pg_temp.check(jsonb_array_length(pg_temp.classes('academy')->'sessions') = 0, 'not on the roster');
reset role;

-- Finalized attendance is the student's own; Unknown entries are not records.
select pg_temp.act('owner');
set local role authenticated;
select public.publish_attendance(pg_temp.id('academy'), current_setting('test.s1')::uuid,
  (public.get_attendance(pg_temp.id('academy'), current_setting('test.s1')::uuid)->>'revision')::int, gen_random_uuid());
reset role;
select pg_temp.act('student1');
set local role authenticated;
do $$
declare items jsonb := public.list_my_attendance(pg_temp.id('academy'))->'items';
begin
  perform pg_temp.check(jsonb_array_length(items) = 1 and items->0->>'status' = 'present' and items->0->>'origin' = 'expected', 'own finalized attendance');
  perform pg_temp.check(jsonb_array_length(public.list_my_attendance(pg_temp.id('other'))->'items') = 0, 'other academy has none');
  perform pg_temp.check(jsonb_array_length(public.list_my_results(pg_temp.id('academy'))->'items') = 0, 'no announced results');
  perform pg_temp.check(jsonb_typeof(public.list_my_assessment_dates(pg_temp.id('academy'), now() - interval '1 day', now() + interval '7 days')->'assignments') = 'array', 'assessment dates readable');
end $$;
reset role;

-- Manual suspension closes assessment dates but keeps official records and classes readable.
update public.academy_student_profiles set access_suspended_at = now() where id = pg_temp.profile('r1');
select pg_temp.act('student1');
set local role authenticated;
select pg_temp.check(jsonb_array_length(public.list_my_attendance(pg_temp.id('academy'))->'items') = 1, 'attendance readable while suspended');
select pg_temp.check(jsonb_typeof(public.list_my_results(pg_temp.id('academy'))->'items') = 'array', 'results readable while suspended');
select pg_temp.check(jsonb_array_length(pg_temp.classes('academy')->'sessions') = 1, 'classes readable while suspended');
select pg_temp.expect_error($s$ select public.list_my_assessment_dates(pg_temp.id('academy'), now(), now() + interval '7 days') $s$, 'student_unavailable');
select pg_temp.check((select e->>'access' from jsonb_array_elements(public.list_my_student_academies()) e where e->>'id' = pg_temp.id('academy')::text) = 'suspended', 'access state is suspended');
select pg_temp.check((select e->>'access' from jsonb_array_elements(public.list_my_student_academies()) e where e->>'id' = pg_temp.id('other')::text) = 'active', 'other academy stays active');
reset role;

-- An archived session no longer counts or appears.
select pg_temp.act('owner');
set local role authenticated;
select public.archive_session(pg_temp.id('academy'), current_setting('test.s1')::uuid,
  (select metadata_version from public.sessions where id = current_setting('test.s1')::uuid), gen_random_uuid(), null);
reset role;
select pg_temp.act('student1');
set local role authenticated;
select pg_temp.check(jsonb_array_length(public.list_my_attendance(pg_temp.id('academy'))->'items') = 0, 'archived session excluded from attendance');
select pg_temp.check(jsonb_array_length(pg_temp.classes('academy')->'sessions') = 0, 'archived session excluded from classes');
reset role;

-- Closed years are not read.
update public.academic_years set closed_at = now() where id = pg_temp.id('year');
select pg_temp.act('student1');
set local role authenticated;
select pg_temp.expect_error($s$ select public.list_my_attendance(pg_temp.id('academy')) $s$, 'student_unavailable');
select pg_temp.expect_error($s$ select public.list_my_results(pg_temp.id('academy')) $s$, 'student_unavailable');
select pg_temp.check((select e->>'access' from jsonb_array_elements(public.list_my_student_academies()) e where e->>'id' = pg_temp.id('academy')::text) = 'no_current_year', 'closed year has no current participation');
reset role;

rollback;
