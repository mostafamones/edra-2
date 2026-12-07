-- Upgrade replay, part 2 (scripts/db-ci.sh): runs after 20261212120000_content_lesson_rename.sql over
-- the rows lesson-rename-seed.sql wrote. IDs, drafts and history survive; legacy evidence reads through
-- the Lesson contract. Rolls back its own calls.
\set ON_ERROR_STOP 1
begin;
create function pg_temp.rid(label text) returns uuid language sql as $$ select id from edra_db_test.lesson_rename where name=label $$;
create function pg_temp.check(ok boolean,label text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'Lesson rename upgrade: %',label; end if; end $$;

select pg_temp.check(to_regclass('public.content_units') is null and to_regclass('public.content_unit_labels') is null,'unit tables are gone');
select pg_temp.check((select draft->>'title'='Legacy lesson saved' and version=2 from public.content_lessons where id=pg_temp.rid('lesson') and academy_id=pg_temp.rid('academy')),'the lesson keeps its id, draft and version');
select pg_temp.check((select count(*)>=2 from public.content_drafts where lesson_id=pg_temp.rid('lesson')),'draft history keeps its rows under lesson_id');
select pg_temp.check((select kind='content_lesson' from public.concern_links where concern_id=pg_temp.rid('concern') and entity_id=pg_temp.rid('lesson')),'concern links move to content_lesson');
select pg_temp.check(exists(select 1 from information_schema.columns where table_schema='public' and table_name='session_taught_content' and column_name='lesson_id'),'the taught-content view exposes lesson_id');
select pg_temp.check(edra_private.lesson_prerequisites('{"prerequisites":[{"unitId":"a","kind":"access"},{"lessonId":"b","kind":"access"}]}')
  ='[{"lessonId":"a","kind":"access"},{"lessonId":"b","kind":"access"}]'::jsonb,'saved unitId prerequisites read as lessonId');
select pg_temp.check(edra_private.lesson_prerequisites('{}') is null,'documents without prerequisites stay without them');
select pg_temp.check(edra_private.session_content_fingerprint_items('[{"lessonId":"a","revision":1}]')='[{"unitId":"a","revision":1}]'::jsonb,
  'session content retries keep their original fingerprint');
select pg_temp.check(position('lesson_prerequisites' in pg_get_functiondef('edra_private.exam_document(jsonb)'::regprocedure))>0,'document reads translate prerequisites');
select pg_temp.check((select payload ? 'unit' from edra_private.content_access_requests where id=pg_temp.rid('receipt')),'the receipt itself is not rewritten');

select pg_temp.check(
  (select evidence.candidate = (to_jsonb(c)-'lesson_id'-'lesson_version') || jsonb_build_object('unit_id',c.lesson_id,'unit_version',c.lesson_version)
     from edra_db_test.lesson_publication_evidence evidence, public.content_publication_candidates c where c.lesson_id=pg_temp.rid('planned')),
  'the complete immutable Field-bearing candidate survives');
select pg_temp.check(
  (select evidence.schedule = (to_jsonb(s)-'lesson_id') || jsonb_build_object('unit_id',s.lesson_id)
     from edra_db_test.lesson_publication_evidence evidence, public.content_publication_schedules s where s.lesson_id=pg_temp.rid('planned')),
  'the pending schedule preserves its time, actor, generation and retry state');
select pg_temp.check(
  (select evidence.events = (select jsonb_agg((to_jsonb(e)-'lesson_id') || jsonb_build_object('unit_id',e.lesson_id) order by e.id)
     from public.content_publication_events e where e.lesson_id=pg_temp.rid('planned')) from edra_db_test.lesson_publication_evidence evidence),
  'all publication history and candidate references survive');

grant usage on schema edra_db_test to authenticated;
grant select on edra_db_test.lesson_rename to authenticated;
select set_config('request.jwt.claim.sub',pg_temp.rid('owner')::text,true);
select pg_temp.check(edra_private.learning_retry(pg_temp.rid('receipt'),pg_temp.rid('academy'),'staff',
  jsonb_build_object('lesson',pg_temp.rid('lesson'),'record',null,'hours',null))->>'grantId'='legacy','a lesson retry replays the legacy unit receipt');
do $$ begin
  perform edra_private.learning_retry(pg_temp.rid('receipt'),pg_temp.rid('academy'),'staff',jsonb_build_object('lesson',gen_random_uuid(),'record',null,'hours',null));
  raise exception 'Lesson rename upgrade: a different lesson must conflict';
exception when others then if sqlerrm<>'request_conflict' then raise; end if;
end $$;
set local role authenticated;
select pg_temp.check((select public.save_content_lesson(pg_temp.rid('academy'),pg_temp.rid('lesson'),2,'{"title":"Saved after rename","description":"","items":[]}'))=3,'the renamed command saves the legacy lesson');
reset role;
rollback;
