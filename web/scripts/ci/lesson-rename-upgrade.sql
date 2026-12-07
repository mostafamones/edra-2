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

-- Curriculum cutover (20261212130000_lesson_curriculum.sql) over the same legacy rows.
create function pg_temp.tree(program uuid,parent uuid default null) returns text language plpgsql as $$
declare acc text; begin
  select coalesce(string_agg(case when c.section_id is null then l.draft->>'title' else s.name||'['||pg_temp.tree(program,s.id)||']' end,',' order by c.position),'') into acc
  from public.content_curriculum_placements c
  left join public.content_curriculum_sections s on s.id=c.section_id
  left join public.content_lessons l on l.id=c.lesson_id
  where c.program_id=program and c.parent_section_id is not distinct from parent;
  return acc;
end $$;
select pg_temp.check(pg_temp.tree((select program_id from edra_db_test.lesson_curriculum_evidence where id=pg_temp.rid('lesson')))
  ='Geometry[Mapped lesson],Solid Geometry[Solid Geometry preview],Legacy lesson saved,Old track[Old track lesson]','legacy Fields, the fields map and the old track program join one grade tree');
select pg_temp.check((select count(*)=2 from public.content_curriculum_sections s join edra_db_test.lesson_curriculum_evidence e on e.id=pg_temp.rid('lesson')
  where s.id in (md5(e.program_id::text||':field:'||pg_temp.rid('field')::text)::uuid,md5(e.program_id::text||':option:'||pg_temp.rid('geometry')::text)::uuid)),'Field sections have derived ids');
select pg_temp.check(pg_temp.tree(pg_temp.rid('old-program'))='' and (select original_track_name='Old track' from public.content_programs where id=pg_temp.rid('old-program')),
  'the old track program is emptied and keeps its name');
select pg_temp.check((select count(*)=2 and bool_and(program_id=pg_temp.rid('old-program')) from public.question_bank_questions where id in (pg_temp.rid('qb-program'),pg_temp.rid('qb-lesson')))
  and (select lesson_id=pg_temp.rid('old-lesson') from public.question_bank_questions where id=pg_temp.rid('qb-lesson')),'question bank questions keep their program and lesson');
select pg_temp.check(pg_temp.tree(pg_temp.rid('closed-track'))='Solid Geometry[Closed lesson]' and pg_temp.tree(pg_temp.rid('closed-grade'))='','a closed year keeps its programs apart');
select pg_temp.check((select count(*)=(select count(*) from edra_db_test.lesson_curriculum_evidence) from public.content_lessons l join edra_db_test.lesson_curriculum_evidence e using (id)
  where (l.version,l.published_version,l.updated_at,l.draft)=(e.version,e.published_version,e.updated_at,e.draft)
    and (l.program_id=e.program_id or l.id=pg_temp.rid('old-lesson'))
    and (select count(*) from public.content_drafts d where d.lesson_id=l.id)=e.drafts),
  'no lesson draft, version, timestamp or draft history is rewritten, and closed-year lessons stay in their programs');
select pg_temp.check((select draft ? 'fieldId' from public.content_lessons where id=pg_temp.rid('planned'))
  and (select draft ? 'fields' from public.content_lessons where id=pg_temp.rid('mapped')),'stored drafts keep their legacy classification until the next write');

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
