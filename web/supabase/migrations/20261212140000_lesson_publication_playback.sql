-- Upcoming first publications and required lesson order (content-and-learning.md "Student experience",
-- learning-access.md "Required lesson order", routing.md "Lesson curriculum cutover contract").
--
-- * Publication readiness is one read-only check shared by the worker and Upcoming:
--   edra_private.lesson_publication_check(lesson, scheduler) raises exactly what a scheduled publication
--   of the latest saved candidate would raise (scheduler authority, archived, closed year, missing
--   candidate, attachment shape, coupon type and prerequisites, materials, asset readiness, assessment
--   audience/compatibility, attachment locks, assessments attached elsewhere, assets being deleted).
--   Its validators are lock- and write-free twins derived here from the installed publish validators, so
--   they cannot drift from them at migration time; the publish path itself keeps its locks and writes.
-- * The worker runs the shared check after taking its locks and before publishing. Its outcomes,
--   reasons, retries, rescheduling, Publish now and history are unchanged.
-- * edra_private.upcoming_lesson(academy, lesson) is {title, scheduledFor} of the saved candidate for a
--   never-published draft whose pending schedule is due within the next seven days and passes the
--   shared check, for a caller whose open, started year, grade/track audience and suspension state admit
--   the lesson's program; otherwise null. It writes and locks nothing.
-- * edra_private.lesson_order_blocker(academy, lesson, record) is null when explanation playback is
--   allowed, {lessonId,title} for the first unfinished earlier required lesson, or {} when that lesson
--   is outside the record's visible lessons. The outermost Require lesson order ancestor section orders
--   its whole subtree (nested sections included). Optional reviews neither require nor wait. A lesson is
--   finished when every explanation video of its live release reaches saved 90% unique watched coverage of
--   a known duration (none: finished); a finished lesson stays replayable. Earlier lessons block whatever
--   the record's access to them. edra_private.lesson_order_blockers evaluates a program in one pass, so the
--   student list computes every row's blocker without re-walking the tree per lesson.
-- * Required order never covers an unmeasurable video (no duration and no provider asset to resolve one):
--   enabling the order, moving under it, clearing Optional review and publishing a required lesson fail
--   with lesson_order_unmeasurable, and Upcoming/the worker share that check. Lessons outside required
--   order publish as before.
-- * Explanation playback authorization (direct calls, the playback token path and progress start/save)
--   raises lesson_order_required while a blocker exists. Documents, answers, grants, coupons,
--   attendance, assessments and solutions are unchanged.
--
-- Requires the staff curriculum migration: public.content_curriculum_sections.require_lesson_order and
-- public.content_curriculum_placements(lesson_id, section_id, parent_section_id, position, optional_review).
begin;

-- Read-only validator twins --------------------------------------------------------------------------
do $$
declare definition text; twin text;
begin
  -- Assessment compatibility without the offering barrier or the assessment row lock.
  definition := pg_get_functiondef('edra_private.content_assessment(uuid,text,uuid)'::regprocedure);
  twin := replace(replace(replace(definition, 'edra_private.content_assessment(', 'edra_private.lesson_assessment_check('),
    'perform edra_private.offering_gate();', ''), ' for share', '');
  if twin = definition or position('lesson_assessment_check(' in twin) = 0 or twin ~* '(for[[:space:]]+(update|share|no key|key share)|offering_gate|pg_advisory)'
    then raise exception 'Assessment compatibility validator changed'; end if;
  execute twin;

  -- Coupon type and prerequisites without the academy-wide serialization lock.
  definition := pg_get_functiondef('edra_private.content_requirements(uuid,jsonb)'::regprocedure);
  twin := replace(replace(definition, 'edra_private.content_requirements(', 'edra_private.lesson_requirements_check('),
    $r$perform pg_advisory_xact_lock(hashtextextended('content-requirements:'||u.academy_id::text,0));$r$, '');
  if position('lesson_requirements_check(' in twin) = 0 or twin ~* '(for[[:space:]]+(update|share|no key|key share)|pg_advisory|insert |update |delete )'
    then raise exception 'Prerequisite validator changed'; end if;
  execute twin;

  -- Materials, readiness, attachment locks and foreign attachments without rewriting the attachment rows.
  -- The final foreign-attachment check only reads other lessons' rows, which the removed writes never touch.
  definition := pg_get_functiondef('edra_private.content_document_before_requirements(uuid,jsonb,boolean)'::regprocedure);
  twin := regexp_replace(regexp_replace(
    replace(replace(definition, 'edra_private.content_document_before_requirements(', 'edra_private.lesson_document_check('),
      'edra_private.content_assessment(', 'edra_private.lesson_assessment_check('),
    'delete from public\.content_assessments [^;]*;', ''), 'insert into public\.content_assessments[^;]*;', '');
  if position('lesson_document_check(' in twin) = 0 or position('content_assessment(' in twin) > 0
    or twin ~* '(for[[:space:]]+(update|share|no key|key share)|pg_advisory|offering_gate|insert |update |delete )'
    or position('assessment_already_attached' in twin) = 0 or position('attachment_locked' in twin) = 0
    then raise exception 'Material validator changed'; end if;
  execute twin;
end $$;

-- What a scheduled publication by p_scheduler would raise now, without locking or writing anything.
-- Returns the candidate it would publish.
create function edra_private.lesson_publication_check(p_lesson uuid, p_scheduler uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare u public.content_lessons; c public.content_publication_candidates;
begin
  select * into strict u from public.content_lessons where id = p_lesson;
  if not exists(select 1 from public.academy_memberships where academy_id = u.academy_id and user_id = p_scheduler
    and suspended_at is null and role in ('owner', 'head_admin', 'admin')) then raise exception 'scheduler_authority_lost'; end if;
  if u.state = 'archived' then raise exception 'archived'; end if;
  if not exists(select 1 from public.content_programs p join public.academic_years y on y.id = p.academic_year_id
    where p.id = u.program_id and y.closed_at is null) then raise exception 'year_closed'; end if;
  c := edra_private.content_latest_candidate(u.id, u.published_revision);
  if c.id is null then raise exception 'confirmation_required'; end if;
  -- edra_private.content_publish: content_document(..., true), then the revision's asset deletion guard.
  perform edra_private.content_attachments(c.document);
  perform edra_private.lesson_requirements_check(u.id, c.document);
  perform edra_private.lesson_document_check(u.id, c.document, true);
  if exists(select 1 from public.content_assets a where a.deletion_token is not null
    and a.id in (select (i->>'assetId')::uuid from jsonb_array_elements(c.document->'items') i where i ? 'assetId')) then
    raise exception 'asset_deleting';
  end if;
  if edra_private.lesson_order_required(u.id) and edra_private.lesson_unmeasurable(c.document) then raise exception 'lesson_order_unmeasurable'; end if;
  return c.id;
end $$;

-- The worker runs the shared check once its locks hold the scheduler's membership and the year.
do $$
declare definition text; updated text;
begin
  definition := pg_get_functiondef('edra_private.execute_content_publication(uuid,integer)'::regprocedure);
  updated := replace(definition, $r$if not found then raise exception 'year_closed'; end if;$r$,
    $r$if not found then raise exception 'year_closed'; end if;
  perform edra_private.lesson_publication_check(u.id, s.scheduled_by);$r$);
  if updated = definition or (length(updated) - length(replace(updated, 'lesson_publication_check', ''))) <> length('lesson_publication_check')
    then raise exception 'Publication worker changed'; end if;
  execute updated;
end $$;

-- Upcoming --------------------------------------------------------------------------------------------
create function edra_private.upcoming_lesson(p_academy uuid, p_lesson uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u public.content_lessons; p public.content_programs; s public.content_publication_schedules; r public.annual_student_records; c uuid;
begin
  select * into u from public.content_lessons where id = p_lesson and academy_id = p_academy;
  -- First publications only: an update keeps the current public release.
  if not found or u.state not in ('draft', 'review') or u.published_revision <> 0 then return null; end if;
  select * into s from public.content_publication_schedules where lesson_id = u.id and state = 'pending'
    and scheduled_for > clock_timestamp() and scheduled_for <= clock_timestamp() + interval '7 days';
  if not found then return null; end if;
  select * into strict p from public.content_programs where id = u.program_id;
  select * into r from public.annual_student_records where id = edra_private.student_caller_record(p_academy, p.academic_year_id);
  if not found or r.level_id <> p.level_id or (p.track_id is not null and r.track_id is distinct from p.track_id) then return null; end if;
  begin
    c := edra_private.lesson_publication_check(u.id, s.scheduled_by);
  exception when others then return null;
  end;
  return jsonb_build_object('title', (select document->>'title' from public.content_publication_candidates where id = c), 'scheduledFor', s.scheduled_for);
end $$;

-- Required lesson order ---------------------------------------------------------------------------------
-- Every explanation video of the live release has saved 90% unique coverage of a known duration. A release
-- without explanation videos is finished vacuously; an unknown duration is never finished (see below).
create function edra_private.lesson_watched(p_lesson uuid, p_record uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(bool_and(a.duration_seconds is not null
    and edra_private.content_watched(coalesce(w.watched, '{}'::nummultirange)) >= a.duration_seconds * 0.9), true)
  from public.content_lessons l
  join public.content_revisions v on v.lesson_id = l.id and v.revision = l.published_revision
  cross join lateral jsonb_array_elements(v.document->'items') i
  left join public.content_assets a on a.id = (i->>'assetId')::uuid
  left join edra_private.content_video_progress w on w.annual_record_id = p_record and w.lesson_id = l.id and w.asset_id = a.id
  where l.id = p_lesson and i->>'kind' = 'explanation';
$$;

-- An explanation video whose 90% can never be saved: no known duration and no provider asset whose duration
-- playback start resolves from the provider (a YouTube video added without its length).
create function edra_private.lesson_unmeasurable(p_document jsonb)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from jsonb_array_elements(coalesce(p_document->'items', '[]'::jsonb)) i
    left join public.content_assets a on a.id = (i->>'assetId')::uuid
    where i->>'kind' = 'explanation' and (a.id is null or (a.duration_seconds is null and a.provider_asset_id is null)));
$$;

-- The lesson is required (not an optional review) under a Require lesson order section.
create function edra_private.lesson_order_required(p_lesson uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  with recursive up(section_id) as (
    select c.parent_section_id from public.content_curriculum_placements c
    where c.lesson_id = p_lesson and not c.optional_review and c.parent_section_id is not null
    union all
    select c.parent_section_id from up join public.content_curriculum_placements c on c.section_id = up.section_id
    where c.parent_section_id is not null
  )
  select exists(select 1 from up join public.content_curriculum_sections s on s.id = up.section_id where s.require_lesson_order);
$$;

-- Required order never meets an unmeasurable video, so it can never lock later lessons for good. Turning the
-- order on, moving a lesson or section under it, clearing Optional review and publishing a required lesson
-- all fail with lesson_order_unmeasurable instead; staff add the video's length or mark the lesson Optional review.
create function edra_private.lesson_order_measurable(p_program uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if exists(select 1 from public.content_lessons l
      join public.content_revisions v on v.lesson_id = l.id and v.revision = l.published_revision
      where l.program_id = p_program and l.state = 'published'
        and edra_private.lesson_unmeasurable(v.document) and edra_private.lesson_order_required(l.id)) then
    raise exception 'lesson_order_unmeasurable';
  end if;
end $$;

create function edra_private.lesson_order_section_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform edra_private.lesson_order_measurable(new.program_id);
  return null;
end $$;
create trigger lesson_order_measurable after update of require_lesson_order on public.content_curriculum_sections
  for each row when (new.require_lesson_order and not old.require_lesson_order) execute function edra_private.lesson_order_section_check();

-- Statement level: a move renumbers many siblings; each touched program is checked once.
create function edra_private.lesson_order_placement_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare program uuid;
begin
  for program in select distinct m.program_id from moved m loop
    perform edra_private.lesson_order_measurable(program);
  end loop;
  return null;
end $$;
create trigger lesson_order_measurable after update on public.content_curriculum_placements
  referencing new table as moved for each statement execute function edra_private.lesson_order_placement_check();

create function edra_private.lesson_order_publication_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if edra_private.lesson_order_required(new.id) and edra_private.lesson_unmeasurable(
      (select v.document from public.content_revisions v where v.lesson_id = new.id and v.revision = new.published_revision)) then
    raise exception 'lesson_order_unmeasurable';
  end if;
  return null;
end $$;
create trigger lesson_order_measurable after update of state, published_revision on public.content_lessons
  for each row when (new.state = 'published' and (old.state <> 'published' or old.published_revision <> new.published_revision))
  execute function edra_private.lesson_order_publication_guard();

-- One pass over a program's ordered sections: for each unfinished required published lesson, the first
-- unfinished earlier required lesson under the same outermost ordered section. Each lesson's coverage is
-- evaluated once. With p_lesson, only that lesson's ordered section up to the lesson is evaluated.
create function edra_private.lesson_order_blockers(p_academy uuid, p_program uuid, p_record uuid, p_lesson uuid default null)
returns table(lesson_id uuid, blocker_id uuid, blocker_title text)
language sql stable security definer set search_path = '' as $$
  with recursive tree(lesson_id, section_id, sort_key, root, optional_review) as (
    select c.lesson_id, c.section_id, array[c.position], case when s.require_lesson_order then s.id end, c.optional_review
    from public.content_curriculum_placements c left join public.content_curriculum_sections s on s.id = c.section_id
    where c.academy_id = p_academy and c.program_id = p_program and c.parent_section_id is null
    union all
    select c.lesson_id, c.section_id, t.sort_key || c.position, coalesce(t.root, case when s.require_lesson_order then s.id end), c.optional_review
    from tree t
    join public.content_curriculum_placements c on c.academy_id = p_academy and c.parent_section_id = t.section_id
    left join public.content_curriculum_sections s on s.id = c.section_id
  ), here as (
    select t.root, t.sort_key from tree t where t.lesson_id = p_lesson
  ), ordered as (
    select t.lesson_id, t.sort_key, t.root, v.document->>'title' as title,
      t.optional_review or edra_private.lesson_watched(t.lesson_id, p_record) as done
    from tree t
    join public.content_lessons l on l.id = t.lesson_id and l.academy_id = p_academy and l.state = 'published'
    join public.content_revisions v on v.lesson_id = l.id and v.revision = l.published_revision
    where t.root is not null
      and (p_lesson is null or exists(select 1 from here h where h.root = t.root and t.sort_key <= h.sort_key))
  ), firsts as (
    select o.lesson_id, o.root, o.done, min(o.sort_key) filter (where not o.done)
      over (partition by o.root order by o.sort_key rows between unbounded preceding and 1 preceding) as first_open
    from ordered o
  )
  select f.lesson_id, b.lesson_id, b.title from firsts f join ordered b on b.root = f.root and b.sort_key = f.first_open
  where not f.done and (p_lesson is null or f.lesson_id = p_lesson);
$$;

-- null when explanation playback is allowed; {lessonId,title} of the blocker; {} when the blocker is outside
-- the record's visible lessons.
create function edra_private.lesson_order_blocker(p_academy uuid, p_lesson uuid, p_record uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when exists(select 1 from public.annual_student_records r join public.content_programs p on p.id = l.program_id
      where r.id = p_record and r.academy_id = p_academy and r.academic_year_id = p.academic_year_id and r.level_id = p.level_id
        and (p.track_id is null or p.track_id = r.track_id))
    then jsonb_build_object('lessonId', b.blocker_id, 'title', b.blocker_title) else '{}'::jsonb end
  from public.content_lessons l
  cross join lateral edra_private.lesson_order_blockers(p_academy, l.program_id, p_record, l.id) b
  where l.id = p_lesson and l.academy_id = p_academy;
$$;

-- Explanation playback authorization: the token path, progress start and save all pass through here.
do $$
declare definition text; updated text;
begin
  definition := pg_get_functiondef('public.authorize_content_material_before_assignments(uuid,uuid,uuid)'::regprocedure);
  updated := replace(definition,
    $r$if item is null or item->>'kind' not in ('explanation','document') then raise exception 'material_unavailable'; end if;$r$,
    $r$if item is null or item->>'kind' not in ('explanation','document') then raise exception 'material_unavailable'; end if;
  if item->>'kind'='explanation' and edra_private.lesson_order_blocker(p_academy_id,p_lesson_id,(scope->>'record')::uuid) is not null then
    raise exception 'lesson_order_required';
  end if;$r$);
  if updated = definition then raise exception 'Explanation playback authorization changed'; end if;
  execute updated;
end $$;

revoke all on function edra_private.lesson_assessment_check(uuid,text,uuid), edra_private.lesson_requirements_check(uuid,jsonb),
  edra_private.lesson_document_check(uuid,jsonb,boolean), edra_private.lesson_publication_check(uuid,uuid),
  edra_private.upcoming_lesson(uuid,uuid), edra_private.lesson_watched(uuid,uuid), edra_private.lesson_order_blocker(uuid,uuid,uuid),
  edra_private.lesson_unmeasurable(jsonb), edra_private.lesson_order_required(uuid), edra_private.lesson_order_measurable(uuid),
  edra_private.lesson_order_blockers(uuid,uuid,uuid,uuid), edra_private.lesson_order_section_check(),
  edra_private.lesson_order_placement_check(), edra_private.lesson_order_publication_guard()
  from public, anon, authenticated;

commit;
