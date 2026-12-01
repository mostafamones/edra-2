-- Quiz retirement preflight (read-only). Returns one JSON document of counts and a classification.
-- It prints no student answers, names, credentials or other personal data.
--
-- Run it against each deployment target before the quiz retirement cutover, for example in the
-- Supabase SQL editor, with psql in a read-only transaction, or through the Management API
-- read-only query endpoint. Rerun it immediately before applying the retirement migration.
--
-- Classification:
--   empty           no quiz definitions or references: retire.
--   unused          definitions only, no work/history: convert with edra_private.convert_unused_quizzes().
--   work_present    attempts, drafts, submissions, marks or results exist: STOP. The owner must
--                   decide how to preserve that history before any conversion.
-- `immutable_references` > 0 means published revisions or saved publication candidates mention a
-- quiz. They are preserved as they are and resolved through the conversion mapping on read.
begin transaction read only;

with
quiz_refs(source, document) as (
  select 'unit_draft', u.draft from public.content_units u
  union all select 'working_draft', d.document from public.content_drafts d
  union all select 'publication_candidate', c.document from public.content_publication_candidates c
  union all select 'published_revision', v.document from public.content_revisions v
),
ref_counts as (
  select source,
    count(*) filter (where exists (select 1 from jsonb_array_elements(coalesce(document->'items','[]')) i
      where i->>'assessmentKind' = 'quiz')) as item_documents,
    count(*) filter (where exists (select 1 from jsonb_array_elements(coalesce(document->'prerequisites','[]')) r
      where r->>'kind' = 'quiz')) as prerequisite_documents
  from quiz_refs group by source
),
work as (
  select jsonb_build_object(
    'quiz_work', (select count(*) from public.quiz_work),
    'quiz_attempts', (select count(*) from public.quiz_attempts),
    'quiz_online_answers', (select count(*) from public.quiz_online_answers),
    'quiz_departures', (select count(*) from public.quiz_departures),
    'quiz_physical_drafts', (select count(*) from public.quiz_physical_drafts),
    'quiz_physical_answers', (select count(*) from public.quiz_physical_answers),
    'quiz_submissions', (select count(*) from public.quiz_submissions),
    'quiz_submission_answers', (select count(*) from public.quiz_submission_answers),
    'quiz_marks', (select count(*) from public.quiz_marks),
    'quiz_corrections', (select count(*) from public.quiz_corrections),
    'quiz_result_publications', (select count(*) from public.quiz_result_publications),
    'quiz_result_effects', (select count(*) from public.quiz_result_effects),
    'quiz_requests', (select count(*) from public.quiz_requests),
    'quiz_closures', (select count(*) from public.quiz_closures)
  ) as counts
),
definitions as (
  select jsonb_build_object(
    'quizzes', (select count(*) from public.quizzes),
    'archived', (select count(*) from public.quizzes where archived_at is not null),
    'without_duration', (select count(*) from public.quizzes where time_limit_minutes is null),
    'parts', (select count(*) from public.quiz_parts),
    'questions', (select count(*) from public.quiz_questions),
    'choices', (select count(*) from public.quiz_choices),
    'audience_groups', (select count(*) from public.quiz_audience_groups),
    'labels', (select count(*) from public.quiz_labels),
    'questions_with_images', (select count(*) from public.quiz_questions where prompt like '%{{image:%'),
    'choices_with_images', (select count(*) from public.quiz_choices where label like '%{{image:%'),
    'by_academy_year', coalesce((select jsonb_agg(jsonb_build_object('academy_id', academy_id, 'academic_year_id', academic_year_id,
      'quizzes', n) order by academy_id, academic_year_id)
      from (select academy_id, academic_year_id, count(*) n from public.quizzes group by 1, 2) x), '[]'),
    'id_collisions_with_exams', (select count(*) from public.quizzes q join public.exams e on e.id = q.id)
  ) as counts
),
refs as (
  select jsonb_build_object(
    'content_attachments', (select count(*) from public.content_assessments where kind = 'quiz'),
    'documents', coalesce((select jsonb_object_agg(source, jsonb_build_object('items', item_documents,
      'prerequisites', prerequisite_documents)) from ref_counts), '{}'),
    'immutable_references', (select coalesce(sum(item_documents + prerequisite_documents), 0) from ref_counts
      where source in ('publication_candidate', 'published_revision'))
  ) as counts
),
runtime as (
  select jsonb_build_object(
    'deadline_job_active', (select coalesce(bool_or(active), false) from cron.job where jobname = 'edra-quiz-deadlines'),
    'deadline_runs_logged', (select count(*) from edra_private.quiz_deadline_runs),
    'year_close_trigger', exists (select 1 from pg_trigger where tgname = 'academic_years_settle_quizzes' and not tgisinternal),
    'conversion_mapping_rows', case when to_regclass('edra_private.quiz_exam_conversions') is null then null
      else (xpath('/row/n/text()', query_to_xml('select count(*) n from edra_private.quiz_exam_conversions', false, true, '')))[1]::text::bigint end,
    'quiz_insert_fenced', exists (select 1 from pg_trigger where tgname = 'quizzes_retired' and not tgisinternal)
  ) as counts
)
select jsonb_pretty(jsonb_build_object(
  'database_time', now(),
  'latest_migration', (select max(version) from supabase_migrations.schema_migrations),
  'definitions', d.counts,
  'work', w.counts,
  'references', r.counts,
  'runtime', x.counts,
  'classification', case
    when exists (select 1 from jsonb_each_text(w.counts) where value::bigint > 0) then 'work_present'
    when (d.counts->>'quizzes')::bigint > 0 then 'unused'
    when (r.counts->>'content_attachments')::bigint > 0 or (r.counts->>'immutable_references')::bigint > 0
      or exists (select 1 from ref_counts where item_documents + prerequisite_documents > 0) then 'dangling_references'
    else 'empty' end
)) as preflight
from work w, definitions d, refs r, runtime x;

rollback;
