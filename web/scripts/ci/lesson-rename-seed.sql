-- Upgrade replay, part 1 (scripts/db-ci.sh): legacy content written through the pre-rename schema,
-- committed on the disposable CI instance before 20261212120000_content_lesson_rename.sql runs.
-- Uses unit names on purpose; lesson-rename-upgrade.sql asserts how they read afterwards. It also holds
-- the curriculum cutover's representative data: flat and map-classified Fields, an earlier track
-- removal's extra grade-wide program with question bank links, and a closed year.
\set ON_ERROR_STOP 1
begin;
do $$ begin
  if (select count(*) from edra_db_test.target)<>1 or not exists(select 1 from edra_db_test.target where name like 'edra-db-check-%') then raise exception 'Isolated Edra test target required'; end if;
end $$;
create table edra_db_test.lesson_rename(name text primary key, id uuid not null default gen_random_uuid());
insert into edra_db_test.lesson_rename(name) values('owner'),('academy'),('lesson'),('concern'),('receipt'),('planned'),('field'),
  ('mapped'),('topic'),('geometry'),('old-program'),('old-lesson'),('qb-program'),('qb-lesson'),
  ('closed-year'),('closed-grade'),('closed-track'),('closed-lesson');
create function pg_temp.rid(label text) returns uuid language sql as $$ select id from edra_db_test.lesson_rename where name=label $$;

insert into auth.users(id) values(pg_temp.rid('owner'));
insert into public.academies(id,name,slug,icon,subject,created_by)
  values(pg_temp.rid('academy'),'Lesson rename upgrade','rename-'||pg_temp.rid('academy'),'school','Math',pg_temp.rid('owner'));
insert into public.academy_memberships(academy_id,user_id,role,created_by) values(pg_temp.rid('academy'),pg_temp.rid('owner'),'owner',pg_temp.rid('owner'));
insert into public.academy_levels(academy_id,level_id,sort_order) values(pg_temp.rid('academy'),'secondary-1',0);
insert into edra_db_test.lesson_rename(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.rid('academy') and closed_at is null;
grant usage on schema edra_db_test to authenticated;
grant select on edra_db_test.lesson_rename to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub',pg_temp.rid('owner')::text,true);
select public.create_content_unit(pg_temp.rid('academy'),pg_temp.rid('year'),'secondary-1',null,pg_temp.rid('lesson'),'Legacy lesson');
select public.save_content_unit(pg_temp.rid('academy'),pg_temp.rid('lesson'),1,'{"title":"Legacy lesson saved","description":"","items":[]}');
-- Save an editorial draft and schedule it with the legacy Field classification.
select public.create_content_unit(pg_temp.rid('academy'),pg_temp.rid('year'),'secondary-1',null,pg_temp.rid('planned'),'Solid Geometry preview');
select public.save_content_field(pg_temp.rid('academy'),pg_temp.rid('field'),'Solid Geometry');
select public.save_content_unit(pg_temp.rid('academy'),pg_temp.rid('planned'),1,
  jsonb_build_object('title','Solid Geometry preview','description','','items','[]'::jsonb,'fieldId',pg_temp.rid('field')));
select public.schedule_content_publication(pg_temp.rid('academy'),pg_temp.rid('planned'),now()+interval '4 days',0);
-- A draft classified through the older field-to-option map.
select public.create_content_unit(pg_temp.rid('academy'),pg_temp.rid('year'),'secondary-1',null,pg_temp.rid('mapped'),'Mapped lesson');
select public.save_content_field(pg_temp.rid('academy'),pg_temp.rid('topic'),'Topic');
select public.save_content_field_option(pg_temp.rid('academy'),pg_temp.rid('topic'),pg_temp.rid('geometry'),'Geometry');
select public.save_content_unit(pg_temp.rid('academy'),pg_temp.rid('mapped'),1,
  jsonb_build_object('title','Mapped lesson','description','','items','[]'::jsonb,'fields',jsonb_build_object(pg_temp.rid('topic'),pg_temp.rid('geometry'))));
reset role;

-- Programs as earlier track removals left them: track_id cleared, original name kept. In the open year one
-- has a lesson and question bank questions; a closed year has its own grade-wide and retired programs.
insert into public.academic_years(id,academy_id,start_year,closed_at) values(pg_temp.rid('closed-year'),pg_temp.rid('academy'),2001,now());
alter table public.content_programs disable trigger offering_available_before_use;
alter table public.content_units disable trigger offering_available_before_use;
insert into public.content_programs(id,academy_id,academic_year_id,level_id,track_id,original_track_name) values
  (pg_temp.rid('old-program'),pg_temp.rid('academy'),pg_temp.rid('year'),'secondary-1',null,'Old track'),
  (pg_temp.rid('closed-grade'),pg_temp.rid('academy'),pg_temp.rid('closed-year'),'secondary-1',null,null),
  (pg_temp.rid('closed-track'),pg_temp.rid('academy'),pg_temp.rid('closed-year'),'secondary-1',null,'Closed track');
insert into public.content_units(id,academy_id,program_id,created_by,draft) values
  (pg_temp.rid('old-lesson'),pg_temp.rid('academy'),pg_temp.rid('old-program'),pg_temp.rid('owner'),'{"title":"Old track lesson","description":"","items":[]}'),
  (pg_temp.rid('closed-lesson'),pg_temp.rid('academy'),pg_temp.rid('closed-track'),pg_temp.rid('owner'),
    jsonb_build_object('title','Closed lesson','description','','items','[]'::jsonb,'fieldId',pg_temp.rid('field')));
alter table public.content_programs enable trigger offering_available_before_use;
alter table public.content_units enable trigger offering_available_before_use;
insert into public.question_bank_questions(academy_id,id,program_id,unit_id,created_by,payload)
  select pg_temp.rid('academy'),pg_temp.rid(q),pg_temp.rid('old-program'),case when q='qb-lesson' then pg_temp.rid('old-lesson') end,pg_temp.rid('owner'),
    jsonb_build_object('prompt','Old track question','choices','[]'::jsonb,'visuals','[]'::jsonb,'source','{}'::jsonb)
  from unnest(array['qb-program','qb-lesson']) q;
-- Every lesson row and its draft history, to show the cutover adds placements without rewriting lessons.
create table edra_db_test.lesson_curriculum_evidence as
select u.id,u.program_id,u.version,u.published_version,u.updated_at,u.draft,(select count(*) from public.content_drafts d where d.unit_id=u.id) as drafts
from public.content_units u where u.academy_id=pg_temp.rid('academy');

-- Compare complete rows after the cutover, including immutable documents and event timestamps.
create table edra_db_test.lesson_publication_evidence as
select (select to_jsonb(c) from public.content_publication_candidates c where unit_id=pg_temp.rid('planned')) as candidate,
       (select to_jsonb(s) from public.content_publication_schedules s where unit_id=pg_temp.rid('planned')) as schedule,
       (select jsonb_agg(to_jsonb(e) order by e.id) from public.content_publication_events e where unit_id=pg_temp.rid('planned')) as events;

insert into public.concerns(id,academy_id,title,created_by) values(pg_temp.rid('concern'),pg_temp.rid('academy'),'Legacy link',pg_temp.rid('owner'));
insert into public.concern_links(academy_id,concern_id,kind,entity_id,created_by)
  values(pg_temp.rid('academy'),pg_temp.rid('concern'),'content_unit',pg_temp.rid('lesson'),pg_temp.rid('owner'));
-- An access receipt exactly as issue_content_access recorded it before the rename.
insert into edra_private.content_access_requests(id,actor_id,academy_id,operation,payload,result)
  values(pg_temp.rid('receipt'),pg_temp.rid('owner'),pg_temp.rid('academy'),'staff',
    jsonb_build_object('unit',pg_temp.rid('lesson'),'record',null,'hours',null),'{"grantId":"legacy"}');
revoke all on edra_db_test.lesson_rename from authenticated;
commit;
