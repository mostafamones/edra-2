-- Student attendance and replacement reads. Disposable CI database only; all fixtures roll back.
begin;
do $$ begin
  if (select count(*) from edra_db_test.target) <> 1
    or not exists(select 1 from edra_db_test.target where name like 'edra-db-check-%')
    then raise exception 'Isolated Edra test target required'; end if;
end $$;

update edra_private.offering_release set enabled = true;
create function public.edra_test_start_fixture_year() returns trigger language plpgsql as $fixture$
begin
  new.student_learning_started_at := coalesce(new.student_learning_started_at, now());
  new.student_learning_start_source := coalesce(new.student_learning_start_source, 'legacy');
  return new;
end $fixture$;
create trigger edra_test_fixture_year_started before insert on public.academic_years
for each row execute function public.edra_test_start_fixture_year();

create temporary table attendance_ids(name text primary key, id uuid not null default gen_random_uuid());
insert into attendance_ids(name) values ('owner'), ('student'), ('online'), ('classmate'), ('academy'), ('other'), ('covered'), ('missed');
grant select, insert on attendance_ids to authenticated;
create function pg_temp.id(label text) returns uuid language sql as $$ select id from attendance_ids where name = label $$;
create function pg_temp.act(label text) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.id(label)::text, true) $$;
create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Student attendance check failed: %', label; end if; end $$;
create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected rejection: %', expected using errcode = 'XX001';
exception when sqlstate 'XX001' then raise;
  when others then if sqlerrm <> expected then raise exception 'Expected %, got %', expected, sqlerrm; end if;
end $$;

select pg_temp.check(not has_function_privilege('anon', 'public.list_my_student_attendance(uuid,text,uuid,uuid,timestamptz)', 'execute')
  and has_function_privilege('authenticated', 'public.list_my_student_attendance(uuid,text,uuid,uuid,timestamptz)', 'execute'), 'RPC grants');

insert into auth.users(id) select id from attendance_ids where name in ('owner', 'student', 'online', 'classmate');
insert into public.academies(id, name, slug, icon, subject, created_by)
  select id, 'Attendance ' || name, 'student-attendance-' || id, 'school', 'Math', pg_temp.id('owner')
  from attendance_ids where name in ('academy', 'other');
insert into public.academy_memberships(academy_id, user_id, role, created_by)
  values (pg_temp.id('academy'), pg_temp.id('owner'), 'owner', pg_temp.id('owner'));
insert into attendance_ids(name, id)
  select 'year', id from public.academic_years where academy_id = pg_temp.id('academy');
insert into public.academy_levels(academy_id, level_id, sort_order) values (pg_temp.id('academy'), 'secondary-1', 0);
select pg_temp.act('owner');
insert into attendance_ids(name, id)
  select 'record-' || label, (public.create_student_record(pg_temp.id('academy'), pg_temp.id('year'), 'Attendance ' || label,
    '0105815000' || n, '01158150000', 'secondary-1', null, null, participation::public.student_participation_type)).id
  from (values ('student', 1, 'in_person'), ('online', 2, 'online_only'), ('classmate', 3, 'in_person')) v(label, n, participation);
update public.academy_student_profiles p set user_id = a.id, linked_at = now()
from public.annual_student_records r, attendance_ids a
where p.id = r.academy_student_profile_id and a.name in ('student', 'online', 'classmate')
  and r.id = pg_temp.id('record-' || a.name);

do $$ declare label text; asset uuid; begin
  foreach label in array array['covered', 'missed'] loop
    perform public.create_content_lesson(pg_temp.id('academy'), pg_temp.id('year'), 'secondary-1', null, pg_temp.id(label), label);
    asset := gen_random_uuid();
    insert into public.content_assets(id, academy_id, lesson_id, created_by, kind, name, mime_type, status, playback_id, duration_seconds)
      values (asset, pg_temp.id('academy'), pg_temp.id(label), pg_temp.id('owner'), 'video', 'Video', 'video/mp4', 'ready', 'test-playback', 100);
    perform public.save_content_lesson(pg_temp.id('academy'), pg_temp.id(label), 1, jsonb_build_object('title', label, 'description', '', 'accessDays', 7,
      'items', jsonb_build_array(jsonb_build_object('id', asset, 'kind', 'explanation', 'title', 'Video', 'assetId', asset))));
    perform public.change_content_lesson(pg_temp.id('academy'), pg_temp.id(label), 2, 'publish');
  end loop;
end $$;

create function pg_temp.make_class(label text, mandatory boolean, lessons text[], mark text, publish boolean)
returns uuid language plpgsql as $$
declare academy uuid := pg_temp.id('academy'); schedule uuid; sid uuid;
begin
  schedule := public.create_schedule(academy, pg_temp.id('year'), label, 'recurring', 'level', null, 'secondary-1', null, mandatory, 'Room 2',
    '[{"weekday":1,"startsAt":"17:00","endsAt":"18:00"}]', '[]');
  select session_id into sid from public.start_session(academy, schedule, gen_random_uuid());
  if cardinality(lessons) > 0 then
    perform public.save_session_content(academy, sid, 0, (select jsonb_agg(jsonb_build_object('lessonId', pg_temp.id(t.lesson), 'revision', 1)
      order by t.position) from unnest(lessons) with ordinality t(lesson, position)), gen_random_uuid());
  end if;
  perform public.apply_attendance_changes(academy, sid, jsonb_build_array(jsonb_build_object('annual_student_record_id',
    pg_temp.id('record-student'), 'expected_version', 0, 'status', mark)), 'bulk', gen_random_uuid());
  if publish then
    perform public.publish_attendance(academy, sid,
      (select revision from public.attendance_sheets where session_id = sid), gen_random_uuid());
  end if;
  perform public.end_session(academy, sid);
  insert into attendance_ids(name, id) values (label, sid);
  return sid;
end $$;
create function pg_temp.detail(label text) returns jsonb language sql as $$
  select public.list_my_student_attendance(pg_temp.id('academy'), p_session_id => pg_temp.id(label))
$$;

set local role authenticated;
insert into attendance_ids(name, id)
select 'planned', public.create_schedule(pg_temp.id('academy'), pg_temp.id('year'), 'Double lesson', 'recurring',
  'level', null, 'secondary-1', null, true, 'Room 2',
  (select jsonb_agg(jsonb_build_object('weekday', extract(isodow from now() at time zone 'Africa/Cairo'),
    'startsAt', t.start_time, 'endsAt', t.end_time)) from (values ('14:00', '15:00'), ('16:00', '17:00')) t(start_time, end_time)), '[]');
select pg_temp.make_class('original', true, array['covered', 'missed'], 'absent', true);
select pg_temp.make_class('replacement', false, array['covered'], 'late', true);
select pg_temp.make_class('draft', true, array['covered'], 'present', false);
select public.record_attendance_replacement(pg_temp.id('academy'), pg_temp.id('replacement'), pg_temp.id('record-student'),
  pg_temp.id('original'), array[pg_temp.id('covered')], gen_random_uuid());
select pg_temp.expect_error($s$ select public.list_my_student_attendance(pg_temp.id('academy')) $s$, 'student_unavailable');
reset role;

-- Put the original outside 30 days but inside 90. Its detail remains reachable from the replacement.
alter table public.sessions disable trigger sessions_protect_write;
update public.sessions set started_at = now() - interval '40 days', ended_at = now() - interval '40 days' + interval '1 hour',
  auto_end_at = now() - interval '40 days' + interval '1 hour' where id = pg_temp.id('original');
alter table public.sessions enable trigger sessions_protect_write;

select pg_temp.act('student');
set local role authenticated;
select pg_temp.expect_error($s$ select public.list_my_student_attendance(pg_temp.id('other')) $s$, 'student_unavailable');
do $$
declare original jsonb := pg_temp.detail('original'); replacement jsonb := pg_temp.detail('replacement');
  recent jsonb := public.list_my_student_attendance(pg_temp.id('academy')); longer jsonb := public.list_my_student_attendance(pg_temp.id('academy'), '90_days');
planned_at timestamptz := (((now() at time zone 'Africa/Cairo')::date + time '16:00') at time zone 'Africa/Cairo');
planned jsonb := public.list_my_student_attendance(pg_temp.id('academy'), p_schedule_id => pg_temp.id('planned'), p_starts_at => planned_at);
begin
  perform pg_temp.check(planned->>'state' = 'planned' and (planned->>'startsAt')::timestamptz = planned_at,
    'exact schedule occurrence selects the second slot on the same day');
  perform pg_temp.check(jsonb_array_length(recent) = 1 and recent#>>'{0,sessionId}' = pg_temp.id('replacement')::text
    and jsonb_array_length(recent#>'{0,replacementFor}') = 1, 'period filters official class history, leaving cross-period links');
  perform pg_temp.check(jsonb_array_length(longer) = 2 and longer#>>'{1,status}' = 'absent' and longer#>>'{1,madeUp}' = 'true',
    'official original absence remains in history');
  perform pg_temp.check(original#>>'{related,0,sessionId}' = pg_temp.id('replacement')::text
    and original#>>'{related,0,relationship}' = 'replacement' and original->>'status' = 'absent', 'original-to-replacement link');
  perform pg_temp.check(replacement#>>'{related,0,sessionId}' = pg_temp.id('original')::text
    and replacement#>>'{related,0,relationship}' = 'original' and replacement->>'status' = 'late', 'replacement-to-original link');
  perform pg_temp.check(original#>>'{materials,0,madeUp}' = 'true'
    and original#>>'{materials,0,lesson,id}' = pg_temp.id('covered')::text
    and original#>>'{materials,1,madeUp}' = 'false' and original#>'{materials,1,lesson}' = 'null'::jsonb,
    'only covered material was recovered and only active lesson access yields a link');
  perform pg_temp.check(pg_temp.detail('draft')->'status' = 'null'::jsonb and pg_temp.detail('draft')->'materials' = '[]'::jsonb,
    'draft attendance and unpublished materials are withheld');
end $$;
reset role;

select pg_temp.act('classmate');
set local role authenticated;
select pg_temp.check(public.list_my_student_attendance(pg_temp.id('academy')) = '[]'::jsonb
  and pg_temp.detail('original')->'status' = 'null'::jsonb and pg_temp.detail('original')->'related' = '[]'::jsonb,
  'classmate sees their own empty record and no replacement information');
reset role;
select pg_temp.act('online');
set local role authenticated;
select pg_temp.expect_error($s$ select pg_temp.detail('original') $s$, 'student_unavailable');
reset role;

update public.academy_student_profiles set access_suspended_at = now() where user_id = pg_temp.id('student');
select pg_temp.act('student');
set local role authenticated;
select pg_temp.check(pg_temp.detail('original')->>'status' = 'absent'
  and pg_temp.detail('original')#>>'{materials,0,madeUp}' = 'true'
  and pg_temp.detail('original')#>'{materials,0,lesson}' = 'null'::jsonb,
  'suspended students keep official history and coverage without protected lesson links');
select pg_temp.expect_error($s$ select pg_temp.detail('draft') $s$, 'not_found');
reset role;

select pg_temp.act('owner');
set local role authenticated;
select public.archive_session(pg_temp.id('academy'), pg_temp.id('replacement'),
  (select metadata_version from public.sessions where id = pg_temp.id('replacement')), gen_random_uuid(), null);
reset role;
select pg_temp.act('student');
set local role authenticated;
select pg_temp.check(pg_temp.detail('original')->>'status' = 'absent'
  and pg_temp.detail('original')->'related' = '[]'::jsonb, 'an archived replacement is excluded without changing the original');
select pg_temp.expect_error($s$ select pg_temp.detail('replacement') $s$, 'not_found');
reset role;

update public.academic_years set closed_at = now() where id = pg_temp.id('year');
set local role authenticated;
select pg_temp.expect_error($s$ select public.list_my_student_attendance(pg_temp.id('academy'), 'academic_year') $s$, 'student_unavailable');
reset role;
rollback;
