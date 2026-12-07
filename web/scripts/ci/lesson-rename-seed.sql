-- Upgrade replay, part 1 (scripts/db-ci.sh): legacy content written through the pre-rename schema,
-- committed on the disposable CI instance before 20261212120000_content_lesson_rename.sql runs.
-- Uses unit names on purpose; lesson-rename-upgrade.sql asserts how they read afterwards.
\set ON_ERROR_STOP 1
begin;
do $$ begin
  if (select count(*) from edra_db_test.target)<>1 or not exists(select 1 from edra_db_test.target where name like 'edra-db-check-%') then raise exception 'Isolated Edra test target required'; end if;
end $$;
create table edra_db_test.lesson_rename(name text primary key, id uuid not null default gen_random_uuid());
insert into edra_db_test.lesson_rename(name) values('owner'),('academy'),('lesson'),('concern'),('receipt'),('planned'),('field');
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
reset role;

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
