-- Quiz retirement cutover. Apply after 20261201120000_exam_consolidation_compat.sql and only when
-- the deployed application no longer offers quiz authoring (see docs/technical/exam-consolidation.md).
--
-- 1. Converts unused quizzes to exams (aborts the whole migration if any quiz work or history
--    exists, so a preservation decision must come first).
-- 2. Fences every quiz definition and work table: no insert, update or delete from any path
--    (stale pages, direct RPCs, content creation/copy, workers).
-- 3. Removes quiz from content attachment, creation, copy and picker commands.
-- 4. Stops the quiz deadline worker. Its run log, the tables, enums and functions are retained;
--    physical removal is a later, separately approved migration.

begin;

select edra_private.convert_unused_quizzes();

create function edra_private.reject_quiz_write()
returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'P0001', message = 'quiz_retired';
end;
$$;
revoke all on function edra_private.reject_quiz_write() from public, anon, authenticated;

-- Row-level, so statements that touch no quiz rows (for example year-close settlement) still run.
do $$
declare t text;
begin
  foreach t in array array['quizzes', 'quiz_audience_groups', 'quiz_parts', 'quiz_questions', 'quiz_choices', 'quiz_labels',
    'quiz_work', 'quiz_attempts', 'quiz_online_answers', 'quiz_departures', 'quiz_physical_drafts', 'quiz_physical_answers',
    'quiz_submissions', 'quiz_submission_answers', 'quiz_marks', 'quiz_corrections', 'quiz_result_publications',
    'quiz_result_effects', 'quiz_requests', 'quiz_closures'] loop
    execute format('create trigger %I before insert or update or delete on public.%I for each row execute function edra_private.reject_quiz_write()',
      case when t = 'quizzes' then 'quizzes_retired' else t || '_retired' end, t);
  end loop;
end $$;

-- After conversion no attachment is a quiz; new ones cannot be.
alter table public.content_assessments drop constraint content_assessments_kind_check;
alter table public.content_assessments add constraint content_assessments_kind_check check (kind in ('assignment', 'exam'));

-- Attachment validation: quiz references are retired.
create or replace function edra_private.content_assessment(p_program uuid, p_kind text, p_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare p public.content_programs; a jsonb; t text; g text; active boolean;
begin
  perform edra_private.offering_gate();
  select * into strict p from public.content_programs where id=p_program;
  if p_kind='quiz' then raise exception 'quiz_retired'; end if;
  if p_kind not in ('assignment','exam') then raise exception 'invalid_assessment'; end if;
  t := case p_kind when 'assignment' then 'assignments' else 'exams' end;
  g := case p_kind when 'assignment' then 'assignment_audience_groups' else 'exam_audience_groups' end;
  execute format('select to_jsonb(a) from public.%I a where id=$1 for share',t) into a using p_id;
  if a is null or (a->>'academy_id')::uuid<>p.academy_id or (a->>'academic_year_id')::uuid<>p.academic_year_id
    or a->>'archived_at' is not null or a->>'state'='archived' then raise exception 'incompatible_assessment'; end if;
  if a->>'audience' in ('level','program') then
    if a->>'level_id'<>p.level_id or (p.track_id is not null and (a->>'track_id')::uuid is distinct from p.track_id) then raise exception 'incompatible_assessment'; end if;
  elsif a->>'audience'='groups' then
    execute format('select exists(select 1 from public.%I a join public.groups g on g.id=a.group_id where a.%I=$1 and (g.level_id<>$2 or ($3 is not null and g.track_id is distinct from $3)))',g,p_kind||'_id') into active using p_id,p.level_id,p.track_id;
    if active then raise exception 'incompatible_assessment'; end if;
  else raise exception 'incompatible_assessment'; end if;
  if p_kind='assignment' then return edra_private.assignment_has_activity(p_id);
  else return a->>'work_started_at' is not null or a->>'structure_locked_at' is not null; end if;
end $$;

-- Copying creates an independent exam; a converted quiz reference copies its exam, an unconverted
-- one is refused. Copy callers store the returned id with assessmentKind 'exam' (see below).
create or replace function edra_private.content_copy_assessment(p_kind text, p_id uuid, p_program uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.content_programs; a jsonb; draft jsonb; parts jsonb; new_id uuid:=gen_random_uuid(); source_id uuid:=p_id;
begin
  select * into strict p from public.content_programs where id=p_program;
  if p_kind='quiz' then
    source_id:=edra_private.exam_reference('quiz',p_id::text);
    if source_id is null then raise exception 'quiz_retired'; end if;
  end if;
  if p_kind='assignment' then a:=edra_private.assignment_json(source_id);
  elsif p_kind in ('exam','quiz') then a:=edra_private.exam_json(source_id);
  else raise exception 'invalid_assessment'; end if;
  if (a->>'academy_id')::uuid is distinct from p.academy_id then raise exception 'forbidden'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('title',part->>'title','instructions',coalesce(part->>'instructions',''),'kind',part->>'kind','max_score',part->>'max_score','questions',
    (select coalesce(jsonb_agg(jsonb_build_object('prompt',coalesce(q->>'prompt',''),'model_answer',coalesce(q->>'model_answer',''),'max_score',q->>'max_score','choices',
      (select coalesce(jsonb_agg(jsonb_build_object('label',c->>'label','is_correct',(c->>'is_correct')::boolean) order by (c->>'position')::integer),'[]'::jsonb) from jsonb_array_elements(coalesce(q->'choices','[]')) c)) order by (q->>'position')::integer),'[]'::jsonb)
      from jsonb_array_elements(coalesce(part->'questions','[]')) q)) order by (part->>'position')::integer),'[]'::jsonb)
    into parts from jsonb_array_elements(a->'parts') part;
  draft:=jsonb_build_object('title',a->>'title','instructions',coalesce(a->>'instructions',''),'solution_notes',coalesce(a->>'solution_notes',''),
    'audience',case when p.track_id is null then 'level' else 'program' end,'level_id',p.level_id,'track_id',p.track_id,'group_ids','[]'::jsonb,
    'due_at',null,'time_limit_minutes',a->'time_limit_minutes','parts',parts);
  if p_kind='assignment' then perform public.create_assignment(p.academy_id,p.academic_year_id,new_id,draft);
  else perform public.create_exam(p.academy_id,p.academic_year_id,new_id,draft); end if;
  return new_id;
end $$;

-- Unit copy: as before, with converted quiz items becoming exam items of the fresh copies.
create or replace function public.copy_content_unit(p_academy_id uuid, p_source_id uuid, p_year_id uuid, p_level_id text, p_track_id uuid, p_unit_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare source public.content_units; target public.content_units; doc jsonb; item jsonb; items jsonb:='[]'; mapping jsonb:='{}'; new_assessment uuid; key text;
begin
  perform edra_private.offering_gate();
  perform edra_private.content_actor(p_academy_id);
  select * into source from public.content_units where id=p_source_id and academy_id=p_academy_id and state='published' for share;
  if not found then raise exception 'published_source_required'; end if;
  if exists(select 1 from public.content_units where id=p_unit_id and academy_id=p_academy_id and created_by=auth.uid() and source_unit_id=p_source_id) then return p_unit_id; end if;
  select document into strict doc from public.content_revisions where unit_id=source.id and revision=source.published_revision;
  perform public.create_content_unit(p_academy_id,p_year_id,p_level_id,p_track_id,p_unit_id,doc->>'title');
  select * into strict target from public.content_units where id=p_unit_id;
  for item in select value from jsonb_array_elements(doc->'items') where value->>'kind'='assessment' loop
    key:=(item->>'assessmentKind')||':'||(item->>'assessmentId');
    if not mapping ? key then
      new_assessment:=edra_private.content_copy_assessment(item->>'assessmentKind',(item->>'assessmentId')::uuid,target.program_id);
      mapping:=mapping||jsonb_build_object(key,new_assessment);
    end if;
  end loop;
  for item in select value from jsonb_array_elements(doc->'items') loop
    item:=item||jsonb_build_object('id',gen_random_uuid());
    if item->>'kind' in ('answer','assessment') then
      item:=item||jsonb_build_object('assessmentId',mapping->>((item->>'assessmentKind')||':'||(item->>'assessmentId')),
        'assessmentKind',case when item->>'assessmentKind'='quiz' then 'exam' else item->>'assessmentKind' end);
    end if;
    items:=items||jsonb_build_array(item);
  end loop;
  doc:=(doc-array['couponTypeId','prerequisites'])||jsonb_build_object('items',items,'couponTypeId',edra_private.default_coupon_type(target.program_id));
  perform public.save_content_unit(p_academy_id,p_unit_id,target.version,doc);
  update public.content_units set source_unit_id=source.id where id=p_unit_id;
  return p_unit_id;
end $$;

create or replace function public.copy_content_material(p_academy_id uuid, p_source_id uuid, p_item_id uuid, p_target_id uuid, p_version integer)
returns integer
language plpgsql security definer set search_path = '' as $$
declare target public.content_units; source public.content_units; doc jsonb; item jsonb; assessment jsonb; fresh uuid; additions jsonb:='[]';
begin
  perform edra_private.offering_gate();
  target:=edra_private.content_edit(p_academy_id,p_target_id,p_version);
  select * into source from public.content_units where id=p_source_id and academy_id=p_academy_id and state='published' for share;
  if not found then raise exception 'published_source_required'; end if;
  select document into strict doc from public.content_revisions where unit_id=source.id and revision=source.published_revision;
  select i into item from jsonb_array_elements(doc->'items') i where (i->>'id')::uuid=p_item_id;
  if item is null then raise exception 'not_found'; end if;
  if item->>'kind' in ('answer','assessment') then
    fresh:=edra_private.content_copy_assessment(item->>'assessmentKind',(item->>'assessmentId')::uuid,target.program_id);
    if item->>'kind'='answer' then
      select i into strict assessment from jsonb_array_elements(doc->'items') i where i->>'kind'='assessment' and i->>'assessmentKind'=item->>'assessmentKind' and i->>'assessmentId'=item->>'assessmentId';
      additions:=jsonb_build_array(assessment||jsonb_build_object('id',gen_random_uuid(),'assessmentId',fresh,
        'assessmentKind',case when assessment->>'assessmentKind'='quiz' then 'exam' else assessment->>'assessmentKind' end));
    end if;
    item:=item||jsonb_build_object('assessmentId',fresh,'assessmentKind',case when item->>'assessmentKind'='quiz' then 'exam' else item->>'assessmentKind' end);
  end if;
  additions:=additions||jsonb_build_array((item-'attached')||jsonb_build_object('id',gen_random_uuid()));
  return public.save_content_unit(p_academy_id,p_target_id,p_version,target.draft||jsonb_build_object('items',(target.draft->'items')||additions));
end $$;

create or replace function public.create_content_assessment(p_academy_id uuid, p_unit_id uuid, p_version integer, p_kind text, p_title text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.content_units; p public.content_programs; draft jsonb; part jsonb; new_id uuid:=gen_random_uuid();
begin
  u:=edra_private.content_edit(p_academy_id,p_unit_id,p_version);
  select * into strict p from public.content_programs where id=u.program_id;
  if p_kind='quiz' then raise exception 'quiz_retired'; end if;
  if p_kind not in ('assignment','exam') or char_length(btrim(coalesce(p_title,''))) not between 1 and 200 then raise exception 'validation'; end if;
  part:=jsonb_build_object('title','Part 1','instructions','','kind',case when p_kind='assignment' then 'online_questions' else 'question_sheet' end,
    'questions',jsonb_build_array(jsonb_build_object('prompt','','max_score','1','choices','[]'::jsonb)));
  draft:=jsonb_build_object('title',btrim(p_title),'instructions','','solution_notes','','audience',case when p.track_id is null then 'level' else 'program' end,
    'level_id',p.level_id,'track_id',p.track_id,'group_ids','[]'::jsonb,'due_at',null,'time_limit_minutes',null,'parts',jsonb_build_array(part));
  if p_kind='assignment' then perform public.create_assignment(p_academy_id,p.academic_year_id,new_id,draft);
  else perform public.create_exam(p_academy_id,p.academic_year_id,new_id,draft); end if;
  perform public.save_content_unit(p_academy_id,p_unit_id,p_version,u.draft||jsonb_build_object('items',(u.draft->'items')||jsonb_build_array(jsonb_build_object(
    'id',gen_random_uuid(),'kind','assessment','title',btrim(p_title),'assessmentKind',p_kind,'assessmentId',new_id))));
  return new_id;
end $$;

create or replace function public.content_assessment_options(p_academy_id uuid, p_unit_id uuid, p_offset integer default 0, p_limit integer default 100)
returns table(kind text, id uuid, title text)
language plpgsql security definer set search_path = '' as $$
declare unit public.content_units; program public.content_programs; candidate record; eligible integer:=0; emitted integer:=0;
begin
  perform edra_private.content_actor(p_academy_id);
  if p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 200 then raise exception 'validation'; end if;
  select * into unit from public.content_units u where u.id=p_unit_id and u.academy_id=p_academy_id;
  if not found then raise exception 'not_found'; end if;
  select * into strict program from public.content_programs p where p.id=unit.program_id;
  for candidate in
    select c.* from (
      select 'assignment'::text as kind,a.id,a.title from public.assignments a
        where a.academy_id=p_academy_id and a.academic_year_id=program.academic_year_id and a.state<>'archived'
      union all
      select 'exam',e.id,e.title from public.exams e
        where e.academy_id=p_academy_id and e.academic_year_id=program.academic_year_id and e.archived_at is null
    ) c where not exists(select 1 from public.content_assessments a where a.kind=c.kind and a.assessment_id=c.id)
    order by lower(c.title),c.kind,c.id
  loop
    begin
      perform edra_private.content_assessment(program.id,candidate.kind,candidate.id);
    exception when raise_exception then
      if sqlerrm='incompatible_assessment' then continue; end if;
      raise;
    end;
    if eligible>=p_offset then
      kind:=candidate.kind; id:=candidate.id; title:=candidate.title;
      return next;
      emitted:=emitted+1;
    end if;
    eligible:=eligible+1;
    exit when emitted>=p_limit;
  end loop;
end $$;

-- The deadline worker has nothing left to settle: conversion refused any quiz work above.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'edra-quiz-deadlines';
  end if;
end $$;

commit;
