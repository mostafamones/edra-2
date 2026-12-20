-- Announcements: grants; management and instructor publishing authority (scope, grade vs group, academy/staff-wide,
-- other authors, suspended members, cross-academy identifiers); audience resolution (overlap deduplication,
-- students/parents/both, zero recipients, mixed unauthorized targets rejected whole); frozen recipients (late joins,
-- moves); lifecycle (private drafts, schedules, cancellation, scheduled revalidation, correction history, withdrawal, purge 5 minutes after withdrawal);
-- reactions (replace/remove, aggregate-only recipient shapes, identities for permitted staff); student, parent and
-- staff preview access (staff-only and parent-only isolation, replaced/revoked links, archival); no concern
-- notifications are created; records (attach one, refuse more or unknown, frozen once published) and publication holds (an unopened
-- exam holds a draft and publishes it as the saver once it opens; a released record cannot hold). Only the disposable
-- GitHub Actions database. Everything rolls back.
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
begin if ok is not true then raise exception 'Announcement check failed: %', label; end if; end $$;
create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected rejection: %', expected using errcode = 'XX001';
exception when sqlstate 'XX001' then raise;
  when others then if sqlerrm not like expected then raise exception 'Expected %, got %', expected, sqlerrm; end if;
end $$;

do $$ begin
  if has_table_privilege('authenticated', 'public.announcements', 'select')
    or has_table_privilege('anon', 'public.announcements', 'select')
    or has_table_privilege('authenticated', 'public.announcement_recipients', 'select')
    or has_table_privilege('authenticated', 'public.announcement_reactions', 'insert')
    or has_table_privilege('authenticated', 'public.announcement_scopes', 'insert')
    or has_function_privilege('anon', 'public.save_announcement(uuid,uuid,integer,jsonb,text,timestamptz)', 'execute')
    or not has_function_privilege('authenticated', 'public.save_announcement(uuid,uuid,integer,jsonb,text,timestamptz)', 'execute')
    or has_function_privilege('authenticated', 'public.run_due_announcements(integer)', 'execute')
    or not has_function_privilege('service_role', 'public.run_due_announcements(integer)', 'execute')
    or not has_function_privilege('anon', 'public.list_parent_announcements(text,timestamptz,uuid,integer)', 'execute')
    or not has_function_privilege('anon', 'public.set_parent_announcement_reaction(text,uuid,text)', 'execute')
    or has_function_privilege('anon', 'public.list_staff_parent_announcements(uuid,uuid,timestamptz,uuid,integer)', 'execute')
    or has_function_privilege('authenticated', 'edra_private.announcement_publish(uuid,uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.dev_announcement_activity(uuid,text,text,uuid,uuid,jsonb,boolean)', 'execute')
    or has_function_privilege('authenticated', 'public.dev_announcement_as(uuid,text,text,uuid,text,text,jsonb,boolean)', 'execute')
    or has_function_privilege('authenticated', 'public.dev_run_staff(uuid)', 'execute') then
    raise exception 'Announcement check failed: grants';
  end if;
end $$;

create temporary table ids(name text primary key, id uuid not null default gen_random_uuid());
insert into ids(name) values ('owner'),('admin'),('inst'),('inst2'),('owner-b'),('student1'),('student3'),('academy'),('other'),
  ('ga'),('gb'),('gc'),('g-other'),('a-draft'),('a-group'),('a-inst'),('a-overlap'),('a-parents'),('a-staff'),('a-sched'),('a-cancel'),
  ('a-zero'),('a-mixed'),('a-x');
grant select, insert on pg_temp.ids to authenticated, anon;
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.ids where name = label $$;
create function pg_temp.act(label text) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.id(label)::text, ''), true) $$;
create function pg_temp.input(title text, targets jsonb, delivery text default 'both', mode text default 'students', records jsonb default '[]',
  publish_on jsonb default null) returns jsonb
language sql as $$ select jsonb_build_object('title', title, 'body', 'Body of ' || title, 'mode', mode, 'delivery', case when mode = 'staff' then null else delivery end,
  'targets', targets, 'records', records, 'publishOn', publish_on) $$;
create function pg_temp.r(kind text, id uuid) returns jsonb language sql as $$ select jsonb_build_object('kind', kind, 'id', id) $$;
create function pg_temp.t(kind text, label text default null) returns jsonb language sql as $$
  select jsonb_build_object('kind', kind, 'id', case when kind in ('academy','staff') then null when kind = 'level' then label else pg_temp.id(label)::text end) $$;
create function pg_temp.recipients(p_label text, p_kind text) returns bigint language sql security definer as $$
  select count(*) from public.announcement_recipients r where r.announcement_id = pg_temp.id(p_label) and r.kind = p_kind $$;
create function pg_temp.state(label text) returns text language sql security definer as $$ select state from public.announcements where id = pg_temp.id(label) $$;
create function pg_temp.version(label text) returns integer language sql security definer as $$ select version from public.announcements where id = pg_temp.id(label) $$;

insert into auth.users(id) select id from ids where name in ('owner','admin','inst','inst2','owner-b','student1','student3');
insert into public.academies(id,name,slug,icon,subject,created_by) values
  (pg_temp.id('academy'),'Announce fixture','announce-'||pg_temp.id('academy'),'school','Physics',pg_temp.id('owner')),
  (pg_temp.id('other'),'Other announce fixture','announce-'||pg_temp.id('other'),'school','Physics',pg_temp.id('owner-b'));
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
  (pg_temp.id('academy'),pg_temp.id('owner'),'owner',pg_temp.id('owner')),
  (pg_temp.id('academy'),pg_temp.id('admin'),'admin',pg_temp.id('owner')),
  (pg_temp.id('academy'),pg_temp.id('inst'),'instructor',pg_temp.id('owner')),
  (pg_temp.id('academy'),pg_temp.id('inst2'),'instructor',pg_temp.id('owner')),
  (pg_temp.id('other'),pg_temp.id('owner-b'),'owner',pg_temp.id('owner-b'));
insert into ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.id('academy');
insert into ids(name,id) select 'other-year',id from public.academic_years where academy_id=pg_temp.id('other');
insert into public.academy_levels(academy_id,level_id,sort_order) values
  (pg_temp.id('academy'),'secondary-1',0),(pg_temp.id('academy'),'secondary-2',1),(pg_temp.id('other'),'secondary-1',0);
insert into public.groups(id,academy_id,academic_year_id,level_id,name) values
  (pg_temp.id('ga'),pg_temp.id('academy'),pg_temp.id('year'),'secondary-1','Physics A'),
  (pg_temp.id('gb'),pg_temp.id('academy'),pg_temp.id('year'),'secondary-1','Physics B'),
  (pg_temp.id('gc'),pg_temp.id('academy'),pg_temp.id('year'),'secondary-2','Physics C'),
  (pg_temp.id('g-other'),pg_temp.id('other'),pg_temp.id('other-year'),'secondary-1','Other A');

select pg_temp.act('owner');
set local role authenticated;
insert into ids(name,id) select label,(public.create_student_record(pg_temp.id('academy'),pg_temp.id('year'),'Student '||label,'0108817000'||n,'01188179999',
  level,null,pg_temp.id(grp),'in_person')).id
  from (values('r1',1,'secondary-1','gb'),('r2',2,'secondary-1','gb'),('r3',3,'secondary-1','ga'),('r4',4,'secondary-2','gc'),('r5',5,'secondary-1','ga')) v(label,n,level,grp);
reset role;
select pg_temp.act('owner-b');
set local role authenticated;
insert into ids(name,id) select 'rb',(public.create_student_record(pg_temp.id('other'),pg_temp.id('other-year'),'Student rb','01088179001','01188179999','secondary-1',null,pg_temp.id('g-other'),'in_person')).id;
reset role;
-- student1 holds r1; student3 holds r3.
update public.academy_student_profiles set user_id = pg_temp.id('student1'), linked_at = now()
  where id = (select academy_student_profile_id from public.annual_student_records where id = pg_temp.id('r1'));
update public.academy_student_profiles set user_id = pg_temp.id('student3'), linked_at = now()
  where id = (select academy_student_profile_id from public.annual_student_records where id = pg_temp.id('r3'));

-- Academic notes share these annual records and report links, independently of announcement scope.
select pg_temp.check(not has_table_privilege('authenticated','edra_private.academic_notes','select')
  and not has_function_privilege('anon','public.save_academic_note(uuid,uuid,jsonb)','execute'), 'private notes locked down');
insert into ids(name) values ('student-note'),('staff-note'),('parent-note'),('both-note'),('deleted-note');
create function pg_temp.note_input(rec text, st boolean, pa boolean) returns jsonb language sql as $$
  select jsonb_build_object('studentId',pg_temp.id(rec),'body','Observation','student',st,'parent',pa,'records','[]'::jsonb)
$$;
select pg_temp.act('inst');
set local role authenticated;
select public.save_academic_note(pg_temp.id('academy'),pg_temp.id('student-note'),pg_temp.note_input('r1',true,false));
select public.save_academic_note(pg_temp.id('academy'),pg_temp.id('student-note'),pg_temp.note_input('r1',true,false));
select public.save_academic_note(pg_temp.id('academy'),pg_temp.id('staff-note'),pg_temp.note_input('r1',false,false));
select public.save_academic_note(pg_temp.id('academy'),pg_temp.id('parent-note'),pg_temp.note_input('r1',false,true));
select public.save_academic_note(pg_temp.id('academy'),pg_temp.id('both-note'),pg_temp.note_input('r1',true,true));
select pg_temp.check(jsonb_array_length(public.staff_academic_notes(pg_temp.id('academy'),'student',pg_temp.id('r1'),0))=4,'note replay deduplicated');
select pg_temp.expect_error($s$ select public.save_academic_note(pg_temp.id('academy'),pg_temp.id('staff-note'),pg_temp.note_input('r1',true,true)) $s$,'note_conflict');
select pg_temp.expect_error($s$ select public.save_academic_note(pg_temp.id('academy'),gen_random_uuid(),pg_temp.note_input('rb',false,false)) $s$,'invalid_subject');
select pg_temp.expect_error($s$ select public.save_academic_note(pg_temp.id('academy'),gen_random_uuid(),pg_temp.note_input('r1',true,false)
  || jsonb_build_object('records',jsonb_build_array(pg_temp.r('exam',gen_random_uuid())))) $s$,'invalid_records');
select pg_temp.act('student1');
select pg_temp.check(jsonb_array_length(public.my_academic_notes(pg_temp.id('academy'),0))=2 and
  public.my_academic_notes(pg_temp.id('academy'),0) @> jsonb_build_array(jsonb_build_object('id',pg_temp.id('student-note')),jsonb_build_object('id',pg_temp.id('both-note'))),'student note visibility');
select pg_temp.expect_error($s$ select public.staff_academic_notes(pg_temp.id('academy'),'student',pg_temp.id('r1'),0) $s$,'forbidden');
select pg_temp.act('student3');
select pg_temp.check(public.my_academic_notes(pg_temp.id('academy'),0)='[]','other student cannot see notes');
reset role;
-- Authors delete only their own notes; a deleted note leaves staff, student and parent reads but stays retained.
select pg_temp.act('inst');
set local role authenticated;
select public.save_academic_note(pg_temp.id('academy'),pg_temp.id('deleted-note'),pg_temp.note_input('r1',true,true));
reset role;
select pg_temp.act('admin');
set local role authenticated;
select pg_temp.check(not public.delete_academic_note(pg_temp.id('academy'),pg_temp.id('deleted-note')),'only the author deletes a note');
reset role;
select pg_temp.act('inst');
set local role authenticated;
select pg_temp.check(public.delete_academic_note(pg_temp.id('academy'),pg_temp.id('deleted-note')),'author deletes own note');
select pg_temp.check(not public.staff_academic_notes(pg_temp.id('academy'),'student',pg_temp.id('r1'),0) @> jsonb_build_array(jsonb_build_object('id',pg_temp.id('deleted-note'))),'deleted note leaves staff history');
reset role;
select pg_temp.act('student1');
set local role authenticated;
select pg_temp.check(not public.my_academic_notes(pg_temp.id('academy'),0) @> jsonb_build_array(jsonb_build_object('id',pg_temp.id('deleted-note'))),'deleted note leaves the student portal');
reset role;
select pg_temp.check((select deleted_at is not null and student_retracted_at is not null from edra_private.academic_notes where id = pg_temp.id('deleted-note')),'deleted note is retained and retracted from students');
select pg_temp.check(not edra_private.shared_notes(pg_temp.id('r1'),true,0) @> jsonb_build_array(jsonb_build_object('id',pg_temp.id('deleted-note'))),'deleted note leaves parent reports');

-- Instructor scope: management only; group B for inst, nothing for inst2.
select pg_temp.act('inst');
set local role authenticated;
select pg_temp.expect_error(format($s$ select public.set_announcement_scope(%L,%L,%L) $s$, pg_temp.id('academy'), pg_temp.id('inst'),
  jsonb_build_array(jsonb_build_object('kind','group','id',pg_temp.id('gb')))), 'not_permitted');
select pg_temp.expect_error(format($s$ select public.save_announcement(%L,%L,null,%L,'publish',null) $s$, pg_temp.id('academy'), pg_temp.id('a-x'),
  pg_temp.input('No scope', jsonb_build_array(pg_temp.t('group','gb')))), 'no_scope');
reset role;
select pg_temp.act('admin');
set local role authenticated;
select pg_temp.expect_error(format($s$ select public.set_announcement_scope(%L,%L,%L) $s$, pg_temp.id('academy'), pg_temp.id('inst'),
  jsonb_build_array(jsonb_build_object('kind','group','id',pg_temp.id('g-other')))), 'target_unavailable');
select pg_temp.expect_error(format($s$ select public.set_announcement_scope(%L,%L,'[]') $s$, pg_temp.id('academy'), pg_temp.id('admin')), 'not_found');
select pg_temp.check(jsonb_array_length(public.set_announcement_scope(pg_temp.id('academy'),pg_temp.id('inst'),
  jsonb_build_array(jsonb_build_object('kind','group','id',pg_temp.id('gb'))))->'items') = 1, 'manager assigns a group');
select pg_temp.check((public.announcement_staff_context(pg_temp.id('academy'))->>'canPublish')::boolean, 'managers publish without scope');
reset role;

-- Instructor publishing within scope; a group assignment is not grade authority.
select pg_temp.act('inst');
set local role authenticated;
select pg_temp.check((public.announcement_staff_context(pg_temp.id('academy'))->>'canPublish')::boolean, 'scoped instructor can publish');
select pg_temp.expect_error(format($s$ select public.save_announcement(%L,%L,null,%L,'publish',null) $s$, pg_temp.id('academy'), pg_temp.id('a-x'),
  pg_temp.input('Grade', jsonb_build_array(pg_temp.t('level','secondary-1')))), 'audience_rejected');
select pg_temp.expect_error(format($s$ select public.save_announcement(%L,%L,null,%L,'publish',null) $s$, pg_temp.id('academy'), gen_random_uuid(),
  pg_temp.input('Academy', jsonb_build_array(pg_temp.t('academy')))), 'not_permitted');
select pg_temp.expect_error(format($s$ select public.save_announcement(%L,%L,null,%L,'publish',null) $s$, pg_temp.id('academy'), gen_random_uuid(),
  pg_temp.input('Staff', jsonb_build_array(pg_temp.t('staff')), null, 'staff')), 'not_permitted');
-- Mixed: an authorized group plus an unassigned student is rejected whole, never trimmed.
select pg_temp.expect_error(format($s$ select public.save_announcement(%L,%L,null,%L,'publish',null) $s$, pg_temp.id('academy'), pg_temp.id('a-mixed'),
  pg_temp.input('Mixed', jsonb_build_array(pg_temp.t('group','gb'), pg_temp.t('student','r3')))), 'audience_rejected');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.search_announcement_audience(pg_temp.id('academy'),'', 'student')) o where o->>'id' = pg_temp.id('r3')::text),
  'instructor search offers only covered students');
-- Cross-academy identifiers resolve to nothing.
select pg_temp.expect_error(format($s$ select public.save_announcement(%L,%L,null,%L,'draft',null) $s$, pg_temp.id('academy'), gen_random_uuid(),
  pg_temp.input('Cross', jsonb_build_array(jsonb_build_object('kind','student','id',pg_temp.id('rb'))))), 'target_unavailable');
select pg_temp.check(public.save_announcement(pg_temp.id('academy'),pg_temp.id('a-inst'),null,
  pg_temp.input('Room change for today', jsonb_build_array(pg_temp.t('group','gb'))),'publish',null)->>'state' = 'published', 'scoped instructor publishes directly');
-- A retried create returns the stored announcement.
select pg_temp.check(public.save_announcement(pg_temp.id('academy'),pg_temp.id('a-inst'),null,
  pg_temp.input('Room change for today', jsonb_build_array(pg_temp.t('group','gb'))),'publish',null)->>'state' = 'published', 'create retry returns the row');
reset role;
select pg_temp.check(pg_temp.recipients('a-inst','student') = 2 and pg_temp.recipients('a-inst','parent') = 2, 'group B: two students, two parent reports');
select pg_temp.act('inst2');
set local role authenticated;
select pg_temp.check(not (public.announcement_staff_context(pg_temp.id('academy'))->>'canPublish')::boolean, 'unscoped instructor cannot publish');
select pg_temp.expect_error(format($s$ select public.get_announcement(%L,%L) $s$, pg_temp.id('academy'), pg_temp.id('a-inst')), 'not_found');
select pg_temp.expect_error(format($s$ select public.withdraw_announcement(%L,%L,%s) $s$, pg_temp.id('academy'), pg_temp.id('a-inst'), pg_temp.version('a-inst')), 'not_found');
select pg_temp.check(jsonb_array_length(public.list_announcements(pg_temp.id('academy'),'sent',null,null,null,25,null)->'items') = 0, 'instructors do not browse others');
reset role;

-- Management: overlap deduplication, parent-only, staff-only, zero recipients.
select pg_temp.act('admin');
set local role authenticated;
select pg_temp.check(public.preview_announcement_audience(pg_temp.id('academy'), pg_temp.input('x', jsonb_build_array(pg_temp.t('group','gb'), pg_temp.t('group','ga'),
  pg_temp.t('student','r1'), pg_temp.t('level','secondary-1')))) = '{"students":4,"parents":4,"staff":0}'::jsonb, 'overlapping targets deduplicate');
select pg_temp.check(public.preview_announcement_audience(pg_temp.id('academy'), pg_temp.input('x', jsonb_build_array(pg_temp.t('group','gb')), 'parents'))
  = '{"students":0,"parents":2,"staff":0}'::jsonb, 'parents only');
select pg_temp.check(public.save_announcement(pg_temp.id('academy'),pg_temp.id('a-overlap'),null, pg_temp.input('Overlap',
  jsonb_build_array(pg_temp.t('group','gb'), pg_temp.t('student','r1'), pg_temp.t('student','r3')), 'students'),'publish',null)->>'state' = 'published', 'overlap published');
select pg_temp.check(public.save_announcement(pg_temp.id('academy'),pg_temp.id('a-parents'),null, pg_temp.input('Parents only',
  jsonb_build_array(pg_temp.t('level','secondary-1')), 'parents'),'publish',null)->>'state' = 'published', 'parent-only published');
select pg_temp.check(public.save_announcement(pg_temp.id('academy'),pg_temp.id('a-staff'),null, pg_temp.input('Staff meeting',
  jsonb_build_array(pg_temp.t('staff')), null, 'staff'),'publish',null)->>'state' = 'published', 'staff-only published');
select pg_temp.check(public.save_announcement(pg_temp.id('academy'),pg_temp.id('a-zero'),null, pg_temp.input('Empty grade',
  '[{"kind":"level","id":"secondary-2"}]'::jsonb, 'students'),'draft',null)->>'state' = 'draft', 'a draft may have no recipients yet');
reset role;
select pg_temp.check(not exists (select 1 from public.announcements where title = 'Preview'), 'preview leaves nothing behind');
update public.annual_student_records set archived_at = now() where id = pg_temp.id('r4');
select pg_temp.act('admin');
set local role authenticated;
select pg_temp.expect_error(format($s$ select public.save_announcement(%L,%L,%s,%L,'publish',null) $s$, pg_temp.id('academy'), pg_temp.id('a-zero'),
  pg_temp.version('a-zero'), pg_temp.input('Empty grade', '[{"kind":"level","id":"secondary-2"}]'::jsonb, 'students')), 'no_recipients');
reset role;
select pg_temp.check(pg_temp.recipients('a-overlap','student') = 3 and pg_temp.recipients('a-overlap','parent') = 0, 'overlap recipients are unique');
select pg_temp.check(pg_temp.recipients('a-parents','student') = 0 and pg_temp.recipients('a-parents','parent') = 4, 'parent-only reaches no student');
select pg_temp.check(pg_temp.recipients('a-staff','staff') = 3 and pg_temp.recipients('a-staff','student') + pg_temp.recipients('a-staff','parent') = 0,
  'staff-only reaches the other active staff only');
select pg_temp.check(not exists (select 1 from public.notifications n where n.recipient_id in (pg_temp.id('owner'),pg_temp.id('inst'),pg_temp.id('inst2'))
  and n.created_at >= (select published_at from public.announcements where id = pg_temp.id('a-staff'))), 'no concern notifications are created');

-- List search matches titles and audience labels.
select pg_temp.act('admin');
set local role authenticated;
select pg_temp.check((select array_agg(i->>'id') from jsonb_array_elements(public.list_announcements(pg_temp.id('academy'),'sent',null,null,null,25,'overl')->'items') i)
  = array[pg_temp.id('a-overlap')::text], 'search by title');
select pg_temp.check((select count(*) from jsonb_array_elements(public.list_announcements(pg_temp.id('academy'),'sent',null,null,null,25,'physics b')->'items') i
  where i->>'id' in (pg_temp.id('a-inst')::text, pg_temp.id('a-overlap')::text)) = 2, 'search by audience label');
select pg_temp.check(jsonb_array_length(public.list_announcements(pg_temp.id('academy'),'sent',null,null,null,25,'%')->'items') = 0, 'wildcards are literal');
reset role;

-- Frozen recipients: a late join and a move change nothing published.
update public.annual_student_records set primary_group_id = pg_temp.id('gb') where id = pg_temp.id('r5');
update public.annual_student_records set primary_group_id = pg_temp.id('ga') where id = pg_temp.id('r2');
select pg_temp.check(pg_temp.recipients('a-inst','student') = 2
  and exists (select 1 from public.announcement_recipients where announcement_id = pg_temp.id('a-inst') and recipient_key = pg_temp.id('r2'))
  and not exists (select 1 from public.announcement_recipients where announcement_id = pg_temp.id('a-inst') and recipient_key = pg_temp.id('r5')), 'published audience is frozen');
select pg_temp.expect_error($s$ delete from public.announcement_recipients where announcement_id = pg_temp.id('a-inst') $s$, 'announcement_history');
select pg_temp.expect_error($s$ delete from public.announcements where id = pg_temp.id('a-inst') $s$, 'announcement_history');
select pg_temp.expect_error($s$ update public.announcements set delivery = 'parents' where id = pg_temp.id('a-inst') $s$, 'announcement_history');
update public.annual_student_records set primary_group_id = pg_temp.id('gb') where id = pg_temp.id('r2');
update public.annual_student_records set primary_group_id = pg_temp.id('ga') where id = pg_temp.id('r5');

-- Drafts stay private to management and their author.
select pg_temp.act('inst');
set local role authenticated;
select pg_temp.check(public.save_announcement(pg_temp.id('academy'),pg_temp.id('a-draft'),null, pg_temp.input('Instructor draft',
  jsonb_build_array(pg_temp.t('group','gb'))),'draft',null)->>'state' = 'draft', 'instructor saves a draft');
reset role;
select pg_temp.act('inst2');
set local role authenticated;
select pg_temp.expect_error(format($s$ select public.get_announcement(%L,%L) $s$, pg_temp.id('academy'), pg_temp.id('a-draft')), 'not_found');
reset role;
select pg_temp.act('student1');
set local role authenticated;
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.list_my_announcements(pg_temp.id('academy'),null,null,50)->'items') i
  where i->>'id' in (pg_temp.id('a-draft')::text, pg_temp.id('a-staff')::text, pg_temp.id('a-parents')::text)), 'students never see drafts, staff-only or parent-only');
select pg_temp.check(public.open_my_announcement(pg_temp.id('academy'),pg_temp.id('a-staff'))->>'state' = 'unavailable', 'staff-only cannot be opened by a student');
select pg_temp.expect_error($s$ select public.get_announcement(pg_temp.id('academy'),pg_temp.id('a-inst')) $s$, 'forbidden');
reset role;

-- Student reads: own record only; opening marks read; reactions replace and remove; aggregates only.
select pg_temp.act('student1');
set local role authenticated;
select pg_temp.check((public.list_my_announcements(pg_temp.id('academy'),null,null,50)->>'unread')::int = 2, 'student1 has two unread');
select pg_temp.check(public.open_my_announcement(pg_temp.id('academy'),pg_temp.id('a-inst'))->>'title' = 'Room change for today', 'student opens');
select pg_temp.check((public.list_my_announcements(pg_temp.id('academy'),null,null,50)->>'unread')::int = 1, 'opening marks read');
select pg_temp.check(public.set_my_announcement_reaction(pg_temp.id('academy'),pg_temp.id('a-inst'),'👍')->>'myReaction' = '👍', 'react');
select pg_temp.check(public.set_my_announcement_reaction(pg_temp.id('academy'),pg_temp.id('a-inst'),'❤️')->'reactions' = '[{"emoji":"❤️","count":1}]'::jsonb, 'replace');
select pg_temp.check(not (public.open_my_announcement(pg_temp.id('academy'),pg_temp.id('a-inst')) ?| array['reactors','targets','recipients']), 'no audience or identities');
select pg_temp.check(public.set_my_announcement_reaction(pg_temp.id('academy'),pg_temp.id('a-inst'),null)->>'myReaction' is null, 'remove');
select pg_temp.check(public.set_my_announcement_reaction(pg_temp.id('academy'),pg_temp.id('a-inst'),'😮')->>'myReaction' = '😮', 'react again');
select pg_temp.expect_error($s$ select public.set_my_announcement_reaction(pg_temp.id('academy'),pg_temp.id('a-inst'),'two words') $s$, 'validation');
reset role;
select pg_temp.act('student3');
set local role authenticated;
select pg_temp.check(public.open_my_announcement(pg_temp.id('academy'),pg_temp.id('a-inst'))->>'state' = 'unavailable', 'outside group B cannot open');
select pg_temp.expect_error($s$ select public.set_my_announcement_reaction(pg_temp.id('academy'),pg_temp.id('a-inst'),'👍') $s$, 'not_found');
reset role;

-- Parents through the private link; replaced links stop working; staff preview is read-only.
select pg_temp.act('admin');
set local role authenticated;
select set_config('test.t1', public.get_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1'))#>>'{link,token}', true);
reset role;
set local role anon;
select pg_temp.check(jsonb_array_length(public.parent_academic_notes(current_setting('test.t1'),0))=2 and
  public.parent_academic_notes(current_setting('test.t1'),0) @> jsonb_build_array(jsonb_build_object('id',pg_temp.id('parent-note')),jsonb_build_object('id',pg_temp.id('both-note'))),'parent note visibility');
select pg_temp.check((select array_agg(i->>'id' order by i->>'id') from jsonb_array_elements(public.list_parent_announcements(current_setting('test.t1'),null,null,10)->'items') i)
  = (select array_agg(x order by x) from unnest(array[pg_temp.id('a-inst')::text, pg_temp.id('a-parents')::text]) x), 'parent sees parent-targeted only');
select pg_temp.check(public.open_parent_announcement(current_setting('test.t1'),pg_temp.id('a-overlap'))->>'state' = 'unavailable', 'student-only is not in the report');
select pg_temp.check(public.set_parent_announcement_reaction(current_setting('test.t1'),pg_temp.id('a-inst'),'🙏')->'reactions'
  = '[{"emoji":"😮","count":1},{"emoji":"🙏","count":1}]'::jsonb, 'parent reacts; counts only');
select pg_temp.check(public.list_parent_announcements('AAAAAAAAAAAA',null,null,10) is null, 'unknown link opens nothing');
reset role;
select pg_temp.act('inst');
set local role authenticated;
select pg_temp.check(public.get_staff_parent_announcement(pg_temp.id('academy'),pg_temp.id('r2'),pg_temp.id('a-inst'))->>'read' = 'false', 'preview does not mark read');
select pg_temp.check(public.get_staff_parent_announcement(pg_temp.id('academy'),pg_temp.id('r2'),pg_temp.id('a-inst'))->>'read' = 'false', 'preview stays unread');
reset role;
select pg_temp.act('admin');
set local role authenticated;
select public.change_parent_report_link(pg_temp.id('academy'),pg_temp.id('r1'),'replace');
reset role;
set local role anon;
select pg_temp.check(public.parent_academic_notes(current_setting('test.t1'),0) is null,'replaced link cannot see notes');
select pg_temp.check(public.list_parent_announcements(current_setting('test.t1'),null,null,10) is null, 'replaced link fails');
select pg_temp.check(public.set_parent_announcement_reaction(current_setting('test.t1'),pg_temp.id('a-inst'),'👍') is null, 'replaced link cannot react');
reset role;

-- Reaction identities: author and management yes; other instructors and recipients of student announcements no.
select pg_temp.act('inst');
set local role authenticated;
select pg_temp.check(jsonb_array_length(public.list_announcement_reactors(pg_temp.id('academy'),pg_temp.id('a-inst'))) = 2, 'author sees reactors');
select pg_temp.check((public.get_announcement(pg_temp.id('academy'),pg_temp.id('a-inst'))#>>'{recipients,read,students}')::int = 1, 'author sees read progress');
-- Staff announcement recipient: reacts, sees staff reactors, marks read.
select public.mark_announcement_read(pg_temp.id('academy'),pg_temp.id('a-staff'));
select pg_temp.check(public.announcement_unread(pg_temp.id('academy')) = 0, 'staff read state');
select pg_temp.check(public.set_announcement_reaction(pg_temp.id('academy'),pg_temp.id('a-staff'),'👍')->>'myReaction' = '👍', 'staff recipient reacts');
select pg_temp.check(jsonb_array_length(public.list_announcement_reactors(pg_temp.id('academy'),pg_temp.id('a-staff'))) = 1, 'staff recipients see staff reactors');
select pg_temp.expect_error($s$ select public.set_announcement_reaction(pg_temp.id('academy'),pg_temp.id('a-inst'),'👍') $s$, 'not_found');
reset role;
select pg_temp.act('inst2');
set local role authenticated;
select pg_temp.check(public.announcement_unread(pg_temp.id('academy')) = 1, 'unread staff announcement');
reset role;

-- Correction keeps the audience and the previous text; withdrawal removes access and reactions.
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.check(public.correct_announcement(pg_temp.id('academy'),pg_temp.id('a-inst'),pg_temp.version('a-inst'),'Room change: Room 4','New room is 4')->>'editedAt' is not null, 'management corrects');
select pg_temp.expect_error(format($s$ select public.correct_announcement(%L,%L,1,'x','y') $s$, pg_temp.id('academy'), pg_temp.id('a-inst')), 'stale');
reset role;
select pg_temp.check((select count(*) from public.announcement_revisions where announcement_id = pg_temp.id('a-inst') and title = 'Room change for today') = 1, 'previous text kept');
select pg_temp.check(pg_temp.recipients('a-inst','student') = 2, 'correction keeps the audience');
select pg_temp.act('student1');
set local role authenticated;
select pg_temp.check(public.open_my_announcement(pg_temp.id('academy'),pg_temp.id('a-inst'))->>'editedAt' is not null, 'recipient sees Edited');
reset role;
select pg_temp.act('owner');
set local role authenticated;
select pg_temp.check(public.withdraw_announcement(pg_temp.id('academy'),pg_temp.id('a-inst'),pg_temp.version('a-inst'))->>'state' = 'withdrawn', 'withdrawn');
select pg_temp.check(public.get_announcement(pg_temp.id('academy'),pg_temp.id('a-inst'))->>'state' = 'withdrawn', 'management keeps history');
reset role;
select pg_temp.act('student1');
set local role authenticated;
select pg_temp.check(public.open_my_announcement(pg_temp.id('academy'),pg_temp.id('a-inst'))->>'state' = 'withdrawn', 'withdrawn content is gone');
select pg_temp.expect_error($s$ select public.set_my_announcement_reaction(pg_temp.id('academy'),pg_temp.id('a-inst'),'👍') $s$, 'withdrawn');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.list_my_announcements(pg_temp.id('academy'),null,null,50)->'items') i
  where i->>'id' = pg_temp.id('a-inst')::text), 'withdrawn leaves lists');
reset role;
select pg_temp.expect_error($s$ insert into public.announcement_reactions(announcement_id,academy_id,kind,recipient_key,emoji)
  values (pg_temp.id('a-inst'),pg_temp.id('academy'),'student',pg_temp.id('r2'),'👍') $s$, 'withdrawn');

-- Scheduling: validated when saved, rechecked when due; revoked authority fails it with a reason; cancel stops it.
select pg_temp.act('inst');
set local role authenticated;
select pg_temp.check(public.save_announcement(pg_temp.id('academy'),pg_temp.id('a-sched'),null, pg_temp.input('Scheduled',
  jsonb_build_array(pg_temp.t('group','gb'))),'schedule',now() + interval '1 day')->>'state' = 'scheduled', 'instructor schedules');
select pg_temp.check(public.save_announcement(pg_temp.id('academy'),pg_temp.id('a-cancel'),null, pg_temp.input('Cancelled',
  jsonb_build_array(pg_temp.t('group','gb'))),'schedule',now() + interval '1 day')->>'state' = 'scheduled', 'second schedule');
select pg_temp.check(public.cancel_announcement_schedule(pg_temp.id('academy'),pg_temp.id('a-cancel'),pg_temp.version('a-cancel'))->>'state' = 'draft', 'cancel');
reset role;
update public.announcements set scheduled_for = now() - interval '1 minute' where id = pg_temp.id('a-sched');
delete from public.announcement_scopes where user_id = pg_temp.id('inst');
set local role service_role;
select pg_temp.check(public.run_due_announcements(50) = '{"failed": 1, "purged": 0, "published": 0}'::jsonb, 'revoked scope fails the due schedule');
reset role;
select pg_temp.check(pg_temp.state('a-sched') = 'failed' and (select failure from public.announcements where id = pg_temp.id('a-sched')) = 'no_scope'
  and pg_temp.state('a-cancel') = 'draft' and pg_temp.recipients('a-sched','student') = 0, 'failure recorded; cancelled stays a draft');
insert into public.announcement_scopes(academy_id,academic_year_id,user_id,group_id,created_by)
  values (pg_temp.id('academy'),pg_temp.id('year'),pg_temp.id('inst'),pg_temp.id('gb'),pg_temp.id('owner'));
select pg_temp.act('inst');
set local role authenticated;
select pg_temp.check(public.save_announcement(pg_temp.id('academy'),pg_temp.id('a-sched'),pg_temp.version('a-sched'), pg_temp.input('Scheduled',
  jsonb_build_array(pg_temp.t('group','gb'))),'schedule',now() + interval '10 minutes')->>'state' = 'scheduled', 'author corrects and reschedules');
reset role;
update public.announcements set scheduled_for = now() - interval '1 minute' where id = pg_temp.id('a-sched');
-- r5 joined group B after scheduling: resolution happens at publication.
update public.annual_student_records set primary_group_id = pg_temp.id('gb') where id = pg_temp.id('r5');
set local role service_role;
select pg_temp.check(public.run_due_announcements(50) = '{"failed": 0, "purged": 0, "published": 1}'::jsonb, 'due schedule publishes');
select pg_temp.check(public.run_due_announcements(50) = '{"failed": 0, "purged": 0, "published": 0}'::jsonb, 'a second run publishes nothing');
reset role;
select pg_temp.check(pg_temp.recipients('a-sched','student') = 3, 'scheduled recipients resolve when it publishes');

-- Records: a class prefill offers its schedule as a record; saved records keep their label; unknown records are refused.
select pg_temp.act('admin');
set local role authenticated;
select set_config('test.sched', public.create_schedule(pg_temp.id('academy'),pg_temp.id('year'),'Physics B weekly','recurring','group',pg_temp.id('gb'),null,null,true,'Room 1',
  (select jsonb_agg(jsonb_build_object('weekday',d,'startsAt','17:00','endsAt','18:30')) from generate_series(1,7) d),'[]')::text, true);
select pg_temp.check(public.announcement_class_prefill(pg_temp.id('academy'),null,current_setting('test.sched')::uuid,(now() at time zone 'Africa/Cairo')::date,'17:00')
  #>> '{target,kind}' = 'group', 'class prefill selects the group');
select pg_temp.check(public.announcement_class_prefill(pg_temp.id('academy'),null,current_setting('test.sched')::uuid,(now() at time zone 'Africa/Cairo')::date,'17:00')
  #>> '{records,0,kind}' = 'schedule', 'class prefill offers the schedule record');
select pg_temp.check(public.save_announcement(pg_temp.id('academy'),gen_random_uuid(),null, pg_temp.input('With class', jsonb_build_array(pg_temp.t('group','gb')), 'both', 'students',
  jsonb_build_array(pg_temp.r('schedule',current_setting('test.sched')::uuid))),'draft',null) #>> '{records,0,kind}' = 'schedule', 'a schedule attaches');
select pg_temp.expect_error($s$ select public.save_announcement(pg_temp.id('academy'),gen_random_uuid(),null, pg_temp.input('Unknown record',
  jsonb_build_array(pg_temp.t('group','gb')),'both','students',jsonb_build_array(pg_temp.r('session',gen_random_uuid()))),'draft',null) $s$, 'record_unavailable');
select pg_temp.expect_error($s$ select public.save_announcement(pg_temp.id('academy'),gen_random_uuid(),null, pg_temp.input('Unsupported record kind',
  jsonb_build_array(pg_temp.t('group','gb')),'both','students',jsonb_build_array(pg_temp.r('group',pg_temp.id('ga')))),'draft',null) $s$, 'validation');
select pg_temp.expect_error($s$ select public.save_announcement(pg_temp.id('academy'),gen_random_uuid(),null, pg_temp.input('Two records',
  jsonb_build_array(pg_temp.t('group','gb')),'both','students',jsonb_build_array(pg_temp.r('schedule',current_setting('test.sched')::uuid),
  pg_temp.r('session',gen_random_uuid()))),'draft',null) $s$, 'validation');
select pg_temp.check(jsonb_array_length(public.announcement_record_search(pg_temp.id('academy'),'Physics B weekly',0)->'items') >= 1, 'record search finds the schedule');
reset role;

-- Publication: a standalone exam that has not opened holds a draft until it opens, then publishes as the saver.
insert into ids(name) values ('ex'),('a-hold');
insert into public.exams(id,academy_id,academic_year_id,title,audience,level_id,time_limit_minutes,max_score,question_count,created_by,updated_by)
  values(pg_temp.id('ex'),pg_temp.id('academy'),pg_temp.id('year'),'Exam ex','level','secondary-1',30,20,1,pg_temp.id('owner'),pg_temp.id('owner'));
update public.exams set opens_at = now() + interval '1 day', closes_at = now() + interval '2 days', actual_closes_at = now() + interval '2 days 2 minutes'
  where id = pg_temp.id('ex');
select pg_temp.act('admin');
set local role authenticated;
select pg_temp.check((public.announcement_record_search(pg_temp.id('academy'),'Exam ex',0) #>> '{items,0,pending}')::boolean, 'an unopened exam is pending');
select pg_temp.expect_error($s$ select public.save_announcement(pg_temp.id('academy'),gen_random_uuid(),null, pg_temp.input('Held publish',
  jsonb_build_array(pg_temp.t('group','gb')),'both','students',jsonb_build_array(pg_temp.r('exam',pg_temp.id('ex'))),pg_temp.r('exam',pg_temp.id('ex'))),'publish',null) $s$, 'validation');
select pg_temp.expect_error($s$ select public.save_announcement(pg_temp.id('academy'),gen_random_uuid(),null, pg_temp.input('Held staff',
  jsonb_build_array(pg_temp.t('staff')),'both','staff',jsonb_build_array(pg_temp.r('exam',pg_temp.id('ex'))),pg_temp.r('exam',pg_temp.id('ex'))),'draft',null) $s$, 'validation');
select pg_temp.check(public.save_announcement(pg_temp.id('academy'),pg_temp.id('a-hold'),null, pg_temp.input('Exam opens',
  jsonb_build_array(pg_temp.t('group','gb')),'both','students',jsonb_build_array(pg_temp.r('exam',pg_temp.id('ex'))),pg_temp.r('exam',pg_temp.id('ex'))),'draft',null)
  #>> '{publishOn,kind}' = 'exam', 'an unopened exam holds the draft');
reset role;
set local role service_role;
select pg_temp.check(public.run_due_announcements(50) = '{"failed": 0, "purged": 0, "published": 0}'::jsonb, 'a held draft waits');
reset role;
select pg_temp.check(pg_temp.state('a-hold') = 'draft', 'still a draft before the exam opens');
update public.exams set opens_at = now() - interval '1 minute' where id = pg_temp.id('ex');
set local role service_role;
select pg_temp.check(public.run_due_announcements(50) = '{"failed": 0, "purged": 0, "published": 1}'::jsonb, 'publishes once the exam opens');
reset role;
select pg_temp.check(pg_temp.state('a-hold') = 'published' and pg_temp.recipients('a-hold','student') > 0
  and (select published_by from public.announcements where id = pg_temp.id('a-hold')) = pg_temp.id('admin')
  and (select publish_on_id from public.announcements where id = pg_temp.id('a-hold')) is null, 'published as the saver; hold cleared');
select pg_temp.expect_error($s$ delete from public.announcement_records where announcement_id = pg_temp.id('a-hold') $s$, 'announcement_history');
select pg_temp.act('admin');
set local role authenticated;
select pg_temp.expect_error($s$ select public.save_announcement(pg_temp.id('academy'),gen_random_uuid(),null, pg_temp.input('Already open',
  jsonb_build_array(pg_temp.t('group','gb')),'both','students',jsonb_build_array(pg_temp.r('exam',pg_temp.id('ex'))),pg_temp.r('exam',pg_temp.id('ex'))),'draft',null) $s$, 'record_released');
reset role;

-- Withdrawn announcements are deleted with everything that belongs to them 5 minutes after withdrawal.
update public.announcements set withdrawn_at = now() - interval '6 minutes' where id = pg_temp.id('a-inst');
set local role service_role;
select pg_temp.check((public.run_due_announcements(50)->>'purged')::integer = 1, 'a withdrawn announcement is purged after 5 minutes');
reset role;
select pg_temp.check(not exists (select 1 from public.announcements where id = pg_temp.id('a-inst'))
  and not exists (select 1 from public.announcement_recipients where announcement_id = pg_temp.id('a-inst'))
  and not exists (select 1 from public.announcement_targets where announcement_id = pg_temp.id('a-inst')), 'purge removes its rows');
select pg_temp.expect_error($s$ delete from public.announcements where id = pg_temp.id('a-hold') $s$, 'announcement_history');

-- Whole-class observations never reach student histories. A student observation can also appear on the session.
select pg_temp.act('admin');
set local role authenticated;
insert into ids(name,id) select 'note-session',session_id from public.start_session(pg_temp.id('academy'),current_setting('test.sched')::uuid,gen_random_uuid());
select public.save_academic_note(pg_temp.id('academy'),gen_random_uuid(),pg_temp.note_input(null,false,false) || jsonb_build_object('sessionId',pg_temp.id('note-session')));
select pg_temp.expect_error($s$ select public.save_academic_note(pg_temp.id('academy'),gen_random_uuid(),pg_temp.note_input(null,false,true)
  || jsonb_build_object('sessionId',pg_temp.id('note-session'))) $s$,'invalid_note');
select public.save_academic_note(pg_temp.id('academy'),gen_random_uuid(),pg_temp.note_input('r1',true,false)
  || jsonb_build_object('records',jsonb_build_array(pg_temp.r('session',pg_temp.id('note-session')))));
select pg_temp.check(jsonb_array_length(public.staff_academic_notes(pg_temp.id('academy'),'session',pg_temp.id('note-session'),0))=2,'session subject and link');
select pg_temp.check(jsonb_array_length(public.staff_academic_notes(pg_temp.id('academy'),'student',pg_temp.id('r1'),0))=5,'class note excluded from student');
select pg_temp.act('student1');
select pg_temp.check(public.my_academic_notes(pg_temp.id('academy'),0)#>'{0,records,0}' =
  '{"kind":"session","label":"Physics B weekly"}'::jsonb,'title and type only');
reset role;

-- Suspended and removed staff lose access.
update public.academy_memberships set suspended_at = now() where academy_id = pg_temp.id('academy') and user_id = pg_temp.id('inst');
select pg_temp.act('inst');
set local role authenticated;
select pg_temp.expect_error($s$ select public.staff_academic_notes(pg_temp.id('academy'),'student',pg_temp.id('r1'),0) $s$,'forbidden');
select pg_temp.expect_error($s$ select public.list_announcements(pg_temp.id('academy'),'sent',null,null,null,25,null) $s$, 'forbidden');
reset role;
select pg_temp.act('owner-b');
set local role authenticated;
select pg_temp.expect_error($s$ select public.get_announcement(pg_temp.id('academy'),pg_temp.id('a-staff')) $s$, 'forbidden');
select pg_temp.expect_error($s$ select public.get_announcement(pg_temp.id('other'),pg_temp.id('a-staff')) $s$, 'not_found');
reset role;

rollback;
