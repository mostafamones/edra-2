-- Exam consolidation, compatibility stage (additive).
--
-- Exams become the single timed assessment type. This migration only adds behavior; it does not
-- yet stop quiz writes (see 20261201130000_quiz_retirement.sql):
--   * a durable quiz -> exam conversion mapping and the transactional conversion of unused quizzes;
--   * attached (unit) exams: students participate with a current or expired, unrevoked grant for
--     the published unit whose published revision lists the exam; standalone exams are unchanged;
--   * unit prerequisites and progress count accepted exam submissions;
--   * unit answer materials qualify through exam solution qualification.
-- Immutable revisions and publication candidates are never rewritten. A quiz reference in them is
-- read through the conversion mapping; an unmapped quiz reference fails closed.

begin;

-- ---------------------------------------------------------------------------------------------
-- Conversion mapping. One row per converted quiz; the exam keeps the quiz's id when it is free.

create table edra_private.quiz_exam_conversions (
  quiz_id uuid primary key references public.quizzes(id),
  exam_id uuid not null unique references public.exams(id),
  academy_id uuid not null,
  configured_time_limit_minutes integer,
  time_limit_minutes integer not null,
  cleared_opens_at timestamptz,
  cleared_closes_at timestamptz,
  converted_at timestamptz not null default now()
);
alter table edra_private.quiz_exam_conversions enable row level security;
revoke all on edra_private.quiz_exam_conversions from public, anon, authenticated;

-- The exam a stored assessment reference resolves to: exams directly, converted quizzes through the
-- mapping, anything else (including an unconverted quiz) null.
create function edra_private.exam_reference(p_kind text, p_id text)
returns uuid
language sql stable security definer set search_path = '' as $$
  select case
    when p_kind = 'exam' then (select z.id from public.exams z where z.id::text = p_id)
    when p_kind = 'quiz' then (select c.exam_id from edra_private.quiz_exam_conversions c where c.quiz_id::text = p_id)
  end;
$$;
revoke all on function edra_private.exam_reference(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Conversion of unused quizzes. Transactional and rerunnable: already-mapped quizzes are skipped.
-- Refuses (and converts nothing) when any quiz has work or history, or an id collides with an
-- unrelated exam row. Availability is cleared, never inferred; the configured timer is kept and a
-- missing one becomes 20 minutes. Returns {converted, skipped}.

create function edra_private.convert_unused_quizzes()
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  q public.quizzes%rowtype;
  converted integer := 0;
  skipped integer := 0;
begin
  -- Exclusive table locks fence concurrent quiz authoring and work for the whole conversion.
  lock table public.quizzes, public.quiz_parts, public.quiz_questions, public.quiz_choices, public.quiz_audience_groups,
    public.quiz_labels, public.quiz_work, public.quiz_attempts, public.quiz_physical_drafts, public.quiz_submissions,
    public.quiz_marks, public.quiz_result_publications in share row exclusive mode;
  if exists (select 1 from public.quiz_work) or exists (select 1 from public.quiz_attempts)
    or exists (select 1 from public.quiz_physical_drafts) or exists (select 1 from public.quiz_submissions)
    or exists (select 1 from public.quiz_marks) or exists (select 1 from public.quiz_result_publications)
    or exists (select 1 from public.quiz_departures) or exists (select 1 from public.quiz_corrections)
    or exists (select 1 from public.quiz_closures) or exists (select 1 from public.quiz_result_effects) then
    raise exception using errcode = 'P0001', message = 'quiz_work_present',
      hint = 'Quiz work or history exists. Obtain a preservation decision before converting.';
  end if;
  if exists (select 1 from public.quizzes z join public.exams e on e.id = z.id
      where not exists (select 1 from edra_private.quiz_exam_conversions c where c.quiz_id = z.id))
    or exists (select 1 from public.quiz_parts p join public.exam_parts e on e.id = p.id
      where not exists (select 1 from edra_private.quiz_exam_conversions c where c.quiz_id = p.quiz_id))
    or exists (select 1 from public.quiz_questions p join public.exam_questions e on e.id = p.id
      where not exists (select 1 from edra_private.quiz_exam_conversions c where c.quiz_id = p.quiz_id))
    or exists (select 1 from public.quiz_choices p join public.exam_choices e on e.id = p.id
      where not exists (select 1 from edra_private.quiz_exam_conversions c where c.quiz_id = p.quiz_id)) then
    raise exception using errcode = 'P0001', message = 'conversion_collision';
  end if;

  for q in select * from public.quizzes z order by z.created_at, z.id loop
    if exists (select 1 from edra_private.quiz_exam_conversions c where c.quiz_id = q.id) then
      skipped := skipped + 1;
      continue;
    end if;
    insert into public.exams (id, academy_id, academic_year_id, title, instructions, solution_notes, audience, level_id, track_id,
      time_limit_minutes, max_score, question_count, version, scoring_revision, created_by, created_at, updated_by, updated_at,
      archived_at, archived_by, offering_closed_at)
    values (q.id, q.academy_id, q.academic_year_id, q.title, q.instructions, q.solution_notes, q.audience::text::public.exam_audience,
      q.level_id, q.track_id, coalesce(q.time_limit_minutes, 20), q.max_score, q.question_count, 1, q.scoring_revision,
      q.created_by, q.created_at, q.updated_by, q.updated_at, q.archived_at, q.archived_by, q.offering_closed_at);
    insert into public.exam_audience_groups (exam_id, academy_id, academic_year_id, group_id)
      select q.id, g.academy_id, g.academic_year_id, g.group_id from public.quiz_audience_groups g where g.quiz_id = q.id;
    insert into public.exam_parts (id, academy_id, exam_id, position, title, instructions, kind)
      select p.id, p.academy_id, q.id, p.position, p.title, p.instructions, p.kind::text::public.exam_part_kind
      from public.quiz_parts p where p.quiz_id = q.id;
    insert into public.exam_questions (id, academy_id, exam_id, part_id, position, prompt, model_answer, max_score)
      select x.id, x.academy_id, q.id, x.part_id, x.position, x.prompt, x.model_answer, x.max_score
      from public.quiz_questions x where x.quiz_id = q.id;
    insert into public.exam_choices (id, academy_id, exam_id, question_id, position, label, is_correct)
      select c.id, c.academy_id, q.id, c.question_id, c.position, c.label, c.is_correct
      from public.quiz_choices c where c.quiz_id = q.id;
    insert into public.exam_labels (academy_id, exam_id, label_id, created_at)
      select l.academy_id, q.id, l.label_id, l.created_at from public.quiz_labels l where l.quiz_id = q.id;
    insert into edra_private.quiz_exam_conversions (quiz_id, exam_id, academy_id, configured_time_limit_minutes, time_limit_minutes,
      cleared_opens_at, cleared_closes_at)
    values (q.id, q.id, q.academy_id, q.time_limit_minutes, coalesce(q.time_limit_minutes, 20), q.opens_at, q.closes_at);
    -- Working attachment references follow the definition; immutable revisions are left alone.
    update public.content_assessments set kind = 'exam' where kind = 'quiz' and assessment_id = q.id;
    -- The superseded source is archived so offering, picker and list commands skip it.
    update public.quizzes set archived_at = coalesce(archived_at, clock_timestamp()), archived_by = coalesce(archived_by, updated_by)
      where id = q.id;
    converted := converted + 1;
  end loop;

  -- Working drafts (never revisions or publication candidates) point at the exam.
  update public.content_units u set draft = edra_private.exam_document(u.draft)
    where edra_private.exam_document(u.draft) is distinct from u.draft;
  update public.content_drafts d set document = edra_private.exam_document(d.document)
    where edra_private.exam_document(d.document) is distinct from d.document;
  return jsonb_build_object('converted', converted, 'skipped', skipped);
end;
$$;

-- A document with converted quiz items and prerequisites rewritten to their exams. Unmapped quiz
-- references are left as they are (they fail closed wherever they are read).
create function edra_private.exam_document(p_document jsonb)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when p_document is null or jsonb_typeof(p_document) <> 'object' then p_document else
    p_document
    || case when jsonb_typeof(p_document->'items') = 'array' then jsonb_build_object('items', coalesce((
      select jsonb_agg(case when i->>'assessmentKind' = 'quiz' and c.exam_id is not null
        then i || jsonb_build_object('assessmentKind', 'exam', 'assessmentId', c.exam_id) else i end order by o)
      from jsonb_array_elements(p_document->'items') with ordinality x(i, o)
      left join edra_private.quiz_exam_conversions c on c.quiz_id::text = i->>'assessmentId' and i->>'assessmentKind' = 'quiz'), '[]'::jsonb))
      else '{}'::jsonb end
    || case when jsonb_typeof(p_document->'prerequisites') = 'array' then jsonb_build_object('prerequisites', coalesce((
      select jsonb_agg(case when r->>'kind' = 'quiz' and c.exam_id is not null
        then r || jsonb_build_object('kind', 'exam', 'assessmentId', c.exam_id) else r end order by o)
      from jsonb_array_elements(p_document->'prerequisites') with ordinality x(r, o)
      left join edra_private.quiz_exam_conversions c on c.quiz_id::text = r->>'assessmentId' and r->>'kind' = 'quiz'), '[]'::jsonb))
      else '{}'::jsonb end
  end;
$$;
revoke all on function edra_private.exam_document(jsonb) from public, anon, authenticated;
revoke all on function edra_private.convert_unused_quizzes() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Attached exams.

-- The published unit whose published revision lists the exam (directly, or as a converted quiz),
-- through the exam's one attachment. Null for standalone exams, unpublished units or a published
-- revision that no longer lists it.
create function edra_private.exam_unit(p_exam_id uuid)
returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id from public.content_assessments l
    join public.content_units u on u.id = l.unit_id and u.state = 'published'
    join public.content_revisions v on v.unit_id = u.id and v.revision = u.published_revision
  where l.kind = 'exam' and l.assessment_id = p_exam_id
    and exists (select 1 from jsonb_array_elements(v.document->'items') i
      where i->>'kind' = 'assessment' and edra_private.exam_reference(i->>'assessmentKind', i->>'assessmentId') = p_exam_id);
$$;
revoke all on function edra_private.exam_unit(uuid) from public, anon, authenticated;

-- Unit entitlement for an exam. Standalone exams need none. An attached exam needs its published
-- unit, the record's placement in the unit's program and the record's current grant for that unit:
-- started, active or expired, and not revoked. A revoked current grant never falls back to an older
-- grant, and published visibility alone grants nothing.
create or replace function edra_private.exam_content_access(p_exam_id uuid, p_record_id uuid)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  target_unit uuid;
  program public.content_programs%rowtype;
  r public.annual_student_records%rowtype;
  profile public.academy_student_profiles%rowtype;
begin
  if p_record_id is null or not exists (select 1 from public.exams z where z.id = p_exam_id) then return false; end if;
  if not edra_private.exam_attached(p_exam_id) then return true; end if;
  target_unit := edra_private.exam_unit(p_exam_id);
  if target_unit is null then return false; end if;
  select p.* into program from public.content_programs p join public.content_units u on u.program_id = p.id where u.id = target_unit;
  select x.* into r from public.annual_student_records x where x.id = p_record_id;
  if not found or r.academic_year_id <> program.academic_year_id or r.level_id <> program.level_id
    or (program.track_id is not null and r.track_id is distinct from program.track_id) then return false; end if;
  select x.* into profile from public.academy_student_profiles x where x.id = r.academy_student_profile_id;
  if not found or profile.user_id is null or edra_private.student_access_suspended(r, profile) then return false; end if;
  -- The current grant only (no fallback), started by database clock time, active or expired, unrevoked.
  return exists (select 1 from public.content_access_accounts a
    join public.content_access_grants g on g.id = a.current_grant_id and g.unit_id = a.unit_id and g.annual_record_id = a.annual_record_id
    where a.unit_id = target_unit and a.annual_record_id = p_record_id and g.starts_at <= clock_timestamp()
      and not exists (select 1 from public.content_access_revocations x where x.grant_id = g.id));
end;
$$;

create or replace function edra_private.my_exam_discoverable(p_exam public.exams, p_phase text, p_record_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select p_record_id is not null and edra_private.exam_content_access(p_exam.id, p_record_id) and (
    edra_private.exam_record_participated(p_exam.id, p_record_id)
    or (p_phase in ('scheduled', 'open') and edra_private.exam_is_eligible(p_exam.id, p_record_id))
  );
$$;

-- The exam row lock serializes with content attachment (which holds the exam for share), so the
-- entitlement is rechecked under it.
create or replace function edra_private.start_my_exam_for(p_exam_id uuid, p_record_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  year_id uuid;
begin
  perform edra_private.offering_gate();
  perform edra_private.settle_exam_if_due(p_exam_id);
  select z.academic_year_id into year_id from public.exams z where z.id = p_exam_id;
  if not found then raise exception using errcode = 'P0001', message = 'not_found'; end if;
  perform 1 from public.academic_years y where y.id = year_id for share;
  perform 1 from public.exams z where z.id = p_exam_id for update;
  if not edra_private.exam_content_access(p_exam_id, p_record_id) then
    raise exception using errcode = 'P0001', message = 'content_unavailable';
  end if;
  return edra_private.start_exam_attempt_for(p_exam_id, p_record_id);
end;
$$;

-- Earned exam answer material: the exam is attached to this published unit, unit entitlement
-- holds (expiry is fine, revocation is not) and the exam's solutions qualify for the record
-- (online at actual closure; physical at closure plus an announced result).
create function edra_private.exam_answer_qualified(p_exam_id uuid, p_record_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select edra_private.exam_solutions_available(z, p_record_id, clock_timestamp())
    from public.exams z where z.id = p_exam_id), false)
    and edra_private.exam_content_access(p_exam_id, p_record_id);
$$;
revoke all on function edra_private.exam_answer_qualified(uuid, uuid) from public, anon, authenticated;

create or replace function public.authorize_content_material(p_academy_id uuid, p_unit_id uuid, p_item_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare scope jsonb; item jsonb; asset public.content_assets; exam_id uuid;
begin
  scope := edra_private.learning_student(p_academy_id, p_unit_id);
  select value into item from jsonb_array_elements(scope->'document'->'items') where value->>'id' = p_item_id::text;
  if item->>'kind' is distinct from 'answer' then return public.authorize_content_material_before_assignments(p_academy_id, p_unit_id, p_item_id); end if;
  if item->>'assessmentKind' = 'assignment' then
    if edra_private.assignment_unit((item->>'assessmentId')::uuid) is distinct from p_unit_id
      or not edra_private.assignment_answer_qualified((item->>'assessmentId')::uuid, (scope->>'record')::uuid)
      then raise exception 'material_unavailable'; end if;
  else
    exam_id := edra_private.exam_reference(item->>'assessmentKind', item->>'assessmentId');
    if exam_id is null or edra_private.exam_unit(exam_id) is distinct from p_unit_id
      or not edra_private.exam_answer_qualified(exam_id, (scope->>'record')::uuid)
      then raise exception 'material_unavailable'; end if;
  end if;
  select * into asset from public.content_assets where id = (item->>'assetId')::uuid and academy_id = p_academy_id
    and status = 'ready' and deletion_token is null for share;
  if not found or (asset.kind = 'video' and asset.playback_id is null and asset.youtube_id is null) then raise exception 'material_unavailable'; end if;
  return jsonb_build_object('kind', asset.kind, 'playbackId', asset.playback_id, 'youtubeId', asset.youtube_id, 'storagePath', asset.storage_path,
    'expiresAt', clock_timestamp() + interval '15 minutes');
end $$;

-- Student unit items: exam (and converted quiz) items carry the exam id and whether the record may
-- open it; their answers carry whether they qualify. Assignment behavior is unchanged.
create or replace function public.get_my_content_unit_before_requirements(p_academy_id uuid, p_unit_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare scope jsonb; doc jsonb; items jsonb; record_id uuid;
begin
  scope := edra_private.learning_student(p_academy_id, p_unit_id);
  record_id := (scope->>'record')::uuid;
  doc := public.get_my_content_unit_before_assignments(p_academy_id, p_unit_id);
  select coalesce(jsonb_agg(x.item || case
      when i->>'assessmentKind' = 'assignment' and i->>'kind' in ('assessment', 'answer') then
        jsonb_build_object('assessmentId', i->>'assessmentId', 'available', case when i->>'kind' = 'assessment' then edra_private.content_assignment_openable(p_academy_id,p_unit_id,(i->>'assessmentId')::uuid,record_id)
          else edra_private.assignment_answer_qualified((i->>'assessmentId')::uuid, record_id) end)
      when i->>'assessmentKind' in ('exam', 'quiz') and i->>'kind' in ('assessment', 'answer') then
        jsonb_build_object('assessmentKind', 'exam', 'assessmentId', e.exam_id, 'available', e.exam_id is not null
          and edra_private.exam_unit(e.exam_id) = p_unit_id and case when i->>'kind' = 'assessment'
            then edra_private.exam_content_access(e.exam_id, record_id)
            else edra_private.exam_answer_qualified(e.exam_id, record_id) end)
      else '{}'::jsonb end order by x.ord), '[]') into items
    from jsonb_array_elements(doc->'items') with ordinality x(item, ord)
    join lateral (select value i from jsonb_array_elements(scope->'document'->'items') where value->>'id' = x.item->>'id') original on true
    cross join lateral (select edra_private.exam_reference(i->>'assessmentKind', i->>'assessmentId') as exam_id) e;
  return doc || jsonb_build_object('items', items);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Prerequisites: access, assignment submission and exam submission. Source-unit activation is
-- still required. A legacy quiz requirement in a published revision resolves through the mapping.

create or replace function edra_private.content_requirements(p_unit uuid, p_document jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare u public.content_units; source public.content_units; requirement jsonb; source_document jsonb; requirements jsonb;
begin
  select * into strict u from public.content_units where id=p_unit;
  perform pg_advisory_xact_lock(hashtextextended('content-requirements:'||u.academy_id::text,0));
  if p_document ? 'couponTypeId' and p_document->'couponTypeId'<>'null'::jsonb then
    if jsonb_typeof(p_document->'couponTypeId')<>'string' then raise exception 'validation'; end if;
    perform 1 from public.content_coupon_types t join public.content_programs p on p.id=u.program_id
      where not t.retired and t.id=(p_document->>'couponTypeId')::uuid and t.academy_id=u.academy_id
        and t.academic_year_id=p.academic_year_id and (t.level_id is null or (t.level_id=p.level_id and (t.all_tracks or t.track_id is not distinct from p.track_id)));
    if not found then raise exception 'coupon_type_mismatch'; end if;
  end if;
  requirements:=coalesce(p_document->'prerequisites','[]'::jsonb);
  if jsonb_typeof(requirements) is distinct from 'array' then raise exception 'validation'; end if;
  if jsonb_array_length(requirements)>100 then raise exception 'validation'; end if;
  if (select count(distinct value) from jsonb_array_elements(requirements))<>jsonb_array_length(requirements) then raise exception 'validation'; end if;
  for requirement in select value from jsonb_array_elements(requirements) loop
    if jsonb_typeof(requirement) is distinct from 'object'
      or requirement-array['unitId','kind','assessmentId']<>'{}'::jsonb
      or jsonb_typeof(requirement->'unitId') is distinct from 'string'
      or (requirement->>'kind'='access' and requirement ? 'assessmentId')
      or (requirement->>'kind'<>'access' and jsonb_typeof(requirement->'assessmentId') is distinct from 'string')
      or coalesce(requirement->>'kind','') not in ('access','assignment','exam') then raise exception 'validation'; end if;
    select candidate.* into source from public.content_units candidate
      join public.content_programs sp on sp.id=candidate.program_id
      join public.content_programs tp on tp.id=u.program_id
      where candidate.id=(requirement->>'unitId')::uuid and candidate.academy_id=u.academy_id and candidate.state='published'
        and sp.academic_year_id=tp.academic_year_id and sp.level_id=tp.level_id and sp.track_id is not distinct from tp.track_id;
    if not found or source.id=u.id then raise exception 'invalid_prerequisite'; end if;
    select document into strict source_document from public.content_revisions where unit_id=source.id and revision=source.published_revision;
    if requirement->>'kind'='assignment' and not exists(select 1 from jsonb_array_elements(source_document->'items') item
      where item->>'kind'='assessment' and item->>'assessmentKind'='assignment'
        and item->>'assessmentId'=requirement->>'assessmentId') then raise exception 'invalid_prerequisite'; end if;
    if requirement->>'kind'='exam' and not exists(select 1 from jsonb_array_elements(source_document->'items') item
      where item->>'kind'='assessment'
        and edra_private.exam_reference(item->>'assessmentKind',item->>'assessmentId')::text=requirement->>'assessmentId') then raise exception 'invalid_prerequisite'; end if;
  end loop;
  -- A serialized publication cannot introduce a cycle in the published graph.
  if exists(with recursive dependencies(id) as (
    select (value->>'unitId')::uuid from jsonb_array_elements(requirements)
    union
    select (r.value->>'unitId')::uuid from dependencies d
      join public.content_units x on x.id=d.id and x.academy_id=u.academy_id
      join public.content_revisions v on v.unit_id=x.id and v.revision=x.published_revision
      cross join lateral jsonb_array_elements(coalesce(v.document->'prerequisites','[]'::jsonb)) r(value)
  ) select 1 from dependencies where id=u.id) then raise exception 'prerequisite_cycle'; end if;
end $$;

-- Whether a record satisfies one assessment requirement: an accepted assignment submission or the
-- accepted (official) exam submission. Drafts and attempts never count.
create function edra_private.content_requirement_submitted(p_requirement jsonb, p_record uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_requirement->>'kind' = 'assignment' then exists(select 1 from public.assignment_recipients r
      where r.assignment_id = (p_requirement->>'assessmentId')::uuid and r.annual_student_record_id = p_record
        and r.work_status in ('submitted','late') and r.received_at is not null)
    when p_requirement->>'kind' in ('exam','quiz') then coalesce(exists(select 1 from public.exam_submissions s
      where s.exam_id = edra_private.exam_reference(p_requirement->>'kind', p_requirement->>'assessmentId')
        and s.annual_student_record_id = p_record), false)
    else false end;
$$;
revoke all on function edra_private.content_requirement_submitted(jsonb, uuid) from public, anon, authenticated;

create or replace function edra_private.content_requirements_met(p_unit uuid, p_record uuid)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare requirement jsonb; doc jsonb;
begin
 select v.document into doc from public.content_units u
 join public.content_revisions v on v.unit_id=u.id and v.revision=u.published_revision where u.id=p_unit;
 for requirement in select value from jsonb_array_elements(coalesce(doc->'prerequisites','[]'::jsonb)) loop
  -- Assessment requirements also imply prior activation, including older publications.
  if not edra_private.content_previously_unlocked((requirement->>'unitId')::uuid,p_record) then return false;end if;
  if requirement->>'kind' is distinct from 'access' and not edra_private.content_requirement_submitted(requirement,p_record) then return false;end if;
 end loop;
 return true;
end $$;

create or replace function public.get_my_content_unit_before_progress(p_academy_id uuid, p_unit_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb; scope jsonb; requirement jsonb; requirements jsonb:='[]'::jsonb;
 record_id uuid; title text; unit_title text; source_id uuid; seen uuid[]:='{}'::uuid[]; kind text; assessment_id text;
begin
 result:=public.get_my_content_unit_before_requirements(p_academy_id,p_unit_id);
 scope:=edra_private.learning_student(p_academy_id,p_unit_id);
 record_id:=(scope->>'record')::uuid;
 for requirement in select value from jsonb_array_elements(coalesce(scope->'document'->'prerequisites','[]'::jsonb)) loop
  source_id:=(requirement->>'unitId')::uuid;
  select v.document->>'title' into unit_title from public.content_units u
  join public.content_revisions v on v.unit_id=u.id and v.revision=u.published_revision where u.id=source_id and u.academy_id=p_academy_id;
  if not source_id=any(seen) then
   seen:=array_append(seen,source_id);
   requirements:=requirements||jsonb_build_array(jsonb_build_object('unitId',source_id,'kind','access','assessmentId',null,
    'unitTitle',coalesce(unit_title,'Prerequisite unit'),'title','Previously unlocked',
    'submitted',edra_private.content_previously_unlocked(source_id,record_id)));
  end if;
  if requirement->>'kind'='access' then continue;end if;
  kind:=case when requirement->>'kind'='quiz' then 'exam' else requirement->>'kind' end;
  assessment_id:=case when kind='exam' then edra_private.exam_reference(requirement->>'kind',requirement->>'assessmentId')::text else requirement->>'assessmentId' end;
  select item->>'title' into title from public.content_units u
  join public.content_revisions v on v.unit_id=u.id and v.revision=u.published_revision
  cross join lateral jsonb_array_elements(v.document->'items') item where u.id=source_id and u.academy_id=p_academy_id
  and item->>'kind'='assessment' and case when kind='exam' then edra_private.exam_reference(item->>'assessmentKind',item->>'assessmentId')::text=assessment_id
    else item->>'assessmentKind'=kind and item->>'assessmentId'=assessment_id end;
  requirements:=requirements||jsonb_build_array(jsonb_build_object('unitId',source_id,'kind',kind,
   'assessmentId',coalesce(assessment_id,requirement->>'assessmentId'),'unitTitle',coalesce(unit_title,'Prerequisite unit'),'title',coalesce(title,'Required assessment'),
   'submitted',edra_private.content_requirement_submitted(requirement,record_id)));
 end loop;
 return result||jsonb_build_object('prerequisites',requirements,'prerequisitesMet',edra_private.content_requirements_met(p_unit_id,record_id),
  'couponType',(select name from public.content_coupon_types where id=(scope->'document'->>'couponTypeId')::uuid));
end $$;

-- Staff prerequisite options: assignments and exams of other published units in the same program
-- (converted quiz items are offered as their exams).
create or replace function public.get_content_requirement_options(p_academy_id uuid, p_unit_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare target public.content_units;
begin
  perform edra_private.learning_actor(p_academy_id);
  select * into target from public.content_units where id=p_unit_id and academy_id=p_academy_id;
  if not found then raise exception 'content_unavailable'; end if;
  return jsonb_build_object('types',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name) order by t.name,t.id)
    from public.content_coupon_types t join public.content_programs p on p.id=target.program_id
      where t.level_id is null and t.academy_id=p_academy_id and not t.retired and t.academic_year_id=p.academic_year_id
        and (t.level_id is null or (t.level_id=p.level_id and (t.all_tracks or t.track_id is not distinct from p.track_id)))),'[]'::jsonb),
    'units',coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'title',v.document->>'title','assessments',
      (select jsonb_agg(jsonb_build_object('id',coalesce(edra_private.exam_reference(item->>'assessmentKind',item->>'assessmentId')::text,item->>'assessmentId'),
          'kind',case when item->>'assessmentKind'='assignment' then 'assignment' else 'exam' end,'title',item->>'title') order by ordinal)
        from jsonb_array_elements(v.document->'items') with ordinality x(item,ordinal)
        where item->>'kind'='assessment' and (item->>'assessmentKind'='assignment'
          or edra_private.exam_reference(item->>'assessmentKind',item->>'assessmentId') is not null))) order by v.published_at desc,u.id)
      from public.content_units u join public.content_revisions v on v.unit_id=u.id and v.revision=u.published_revision
      join public.content_programs sp on sp.id=u.program_id join public.content_programs tp on tp.id=target.program_id
      where u.academy_id=p_academy_id and sp.academic_year_id=tp.academic_year_id and sp.level_id=tp.level_id
        and sp.track_id is not distinct from tp.track_id and u.id<>target.id and u.state='published'),'[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Progress: an exam item is complete with the record's accepted exam submission.

create or replace function edra_private.content_unit_progress(p_unit uuid, p_record uuid, p_document jsonb)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare item jsonb; result jsonb:='[]'; done boolean; total integer:=0; completed integer:=0;
  progress edra_private.content_video_progress; duration numeric; watched numeric;
begin
  for item in select value from jsonb_array_elements(p_document->'items') loop
    done:=false;
    if item->>'kind'='explanation' then
      total:=total+1;
      select * into progress from edra_private.content_video_progress where annual_record_id=p_record and unit_id=p_unit and asset_id=(item->>'assetId')::uuid;
      select duration_seconds into duration from public.content_assets where id=(item->>'assetId')::uuid;
      watched:=edra_private.content_watched(coalesce(progress.watched,'{}'::nummultirange));
      done:=coalesce(watched>=duration*0.9,false);
      result:=result||jsonb_build_array(jsonb_build_object('itemId',item->>'id','completed',done,
        'opened',progress.asset_id is not null,'watchedSeconds',watched,'durationSeconds',duration,'positionSeconds',coalesce(progress.position_seconds,0)));
    elsif item->>'kind'='assessment' then
      total:=total+1;
      if item->>'assessmentKind'='assignment' then
        done:=exists(select 1 from public.assignment_recipients r where r.assignment_id=(item->>'assessmentId')::uuid
          and r.annual_student_record_id=p_record and r.work_status in ('submitted','late') and r.received_at is not null);
      elsif item->>'assessmentKind' in ('exam','quiz') then
        done:=coalesce(exists(select 1 from public.exam_submissions s
          where s.exam_id=edra_private.exam_reference(item->>'assessmentKind',item->>'assessmentId') and s.annual_student_record_id=p_record),false);
      end if;
      result:=result||jsonb_build_array(jsonb_build_object('itemId',item->>'id','completed',done));
    end if;
    if done then completed:=completed+1; end if;
  end loop;
  return jsonb_build_object('items',result,'completed',completed,'total',total);
end $$;

-- Course contents count converted quiz items as exams.
create or replace function public.list_my_content_units(p_academy_id uuid, p_offset integer default 0, p_limit integer default 24, p_search text default ''::text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb; items jsonb;
begin
 result:=public.list_my_content_units_before_contents(p_academy_id,p_offset,p_limit,p_search);
 select coalesce(jsonb_agg(x.item||jsonb_build_object('contents',(
   select coalesce(jsonb_agg(jsonb_build_object('kind',c.kind,'total',c.total,'completed',c.completed) order by c.kind),'[]')
   from (
     select case d->>'kind' when 'explanation' then 'video' when 'document' then 'document'
       else case when d->>'assessmentKind'='quiz' then 'exam' else d->>'assessmentKind' end end kind,
       count(*)::integer total,
       count(*) filter (where exists (select 1 from jsonb_array_elements(coalesce(x.item->'progress'->'items','[]')) p
         where p->>'itemId'=d->>'id' and (p->>'completed')::boolean))::integer completed
     from jsonb_array_elements(coalesce(v.document->'items','[]')) d
     where d->>'kind' in ('explanation','document') or (d->>'kind'='assessment' and d->>'assessmentKind' in ('assignment','quiz','exam'))
     group by 1
   ) c)) order by x.ord),'[]') into items
 from jsonb_array_elements(result->'units') with ordinality x(item,ord)
 join public.content_units u on u.id=(x.item->>'id')::uuid
 join public.content_revisions v on v.unit_id=u.id and v.revision=u.published_revision;
 return result||jsonb_build_object('units',items);
end $$;

-- Legacy staff quiz URLs: the exam a converted quiz of this academy became, for active members only.
-- Unknown, unconverted or other-academy ids resolve to null (the normal not-found behavior).
create function public.resolve_retired_quiz(p_academy_id uuid, p_quiz_id uuid)
returns uuid
language sql stable security definer set search_path = '' as $$
  select c.exam_id from edra_private.quiz_exam_conversions c
  where auth.uid() is not null and p_academy_id is not null and public.is_academy_member(p_academy_id)
    and c.quiz_id = p_quiz_id and c.academy_id = p_academy_id;
$$;
revoke all on function public.resolve_retired_quiz(uuid, uuid) from public, anon;
grant execute on function public.resolve_retired_quiz(uuid, uuid) to authenticated;

commit;
