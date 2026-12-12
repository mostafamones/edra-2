-- Staff Student Progress and Online activity (docs/ui/student-details.md "Lesson Progress and Online activity",
-- docs/product/domains/content-and-learning.md "Staff viewing history").
--
-- * edra_private.content_lesson_finishes keeps the first accepted save that made every explanation video of a
--   release reach the saved 90% unique coverage of a known duration. A finish is keyed by the sorted set of
--   explanation assets, so renaming or reordering the same videos keeps it and replaced material starts new
--   work while the earlier finish stays in history. public.save_my_content_progress records it only when that
--   accepted save moved the set from unwatched to watched (it wraps whichever save signature is installed): retries, replays, stale or out-of-order saves and
--   publications that change the set never date a finish, and coverage complete before this migration keeps a
--   watched status with an unknown date. Saves of one record and lesson serialize on an advisory lock, so
--   concurrent saves of two videos still record the finish.
-- * edra_private.student_placements records when an annual record took its current grade/track. Records
--   created before this migration and never written since keep their creation time; edited ones are unknown
--   (null), because earlier placement changes were not recorded.
-- * public.staff_student_progress pages and searches one row per lesson: current published placement-eligible
--   lessons plus lessons evidenced on the same annual record (counted attendance in sessions that taught them,
--   counted replacements, playback, grants, finishes), including archived and former-placement lessons. Rows
--   carry access, current-publication progress, viewing, counted attendance and replacement events, and
--   official submissions. Attendance reads public.counted_attendance/counted_replacements semantics: finalized,
--   unarchived and latest official values only.
-- * public.staff_student_activity returns every evidenced or backlog lesson (bounded) with dated playback
--   opens, finishes, actual expiries and revocations, plus server-side backlog counts, so neither depends on a
--   page. An expiry is actual only when it passed and no extension, newer grant or revocation preceded it.
-- * Both reads require live academy staff membership and an annual record of that academy; they write nothing.
begin;

-- Finish evidence --------------------------------------------------------------------------------------
create table edra_private.content_lesson_finishes (
  annual_record_id uuid not null references public.annual_student_records(id),
  lesson_id uuid not null references public.content_lessons(id),
  assets uuid[] not null check (cardinality(assets) > 0),
  finished_at timestamptz not null,
  primary key (annual_record_id, lesson_id, assets)
);
alter table edra_private.content_lesson_finishes enable row level security;
revoke all on edra_private.content_lesson_finishes from public, anon, authenticated;
create function edra_private.reject_finish_change() returns trigger language plpgsql set search_path = '' as $$
begin raise exception using errcode = 'P0001', message = 'history_protected'; end $$;
create trigger content_lesson_finishes_history before update or delete on edra_private.content_lesson_finishes
for each row execute function edra_private.reject_finish_change();

-- The sorted, distinct explanation assets of a release document.
create function edra_private.lesson_explanation_assets(p_document jsonb) returns uuid[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct (i->>'assetId')::uuid order by (i->>'assetId')::uuid), '{}')
  from jsonb_array_elements(coalesce(p_document->'items', '[]'::jsonb)) i
  where i->>'kind' = 'explanation' and i->>'assetId' is not null;
$$;

-- Every asset has a known duration and saved 90% unique coverage. An empty set is never watched.
create function edra_private.lesson_assets_watched(p_lesson uuid, p_record uuid, p_assets uuid[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select cardinality(p_assets) > 0 and coalesce(bool_and(a.duration_seconds is not null and
    edra_private.content_watched(coalesce(w.watched, '{}'::nummultirange)) >= a.duration_seconds * 0.9), false)
  from unnest(p_assets) x(id)
  left join public.content_assets a on a.id = x.id
  left join edra_private.content_video_progress w on w.annual_record_id = p_record and w.lesson_id = p_lesson and w.asset_id = x.id;
$$;

-- Wrap the installed save, whatever its arguments (the playback-time variant adds p_played_seconds), keeping
-- its exact argument list, defaults and privileges. Exactly one overload must exist.
do $wrap$
declare target regprocedure; names text;
begin
  select p.oid::regprocedure into strict target from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'save_my_content_progress';
  select string_agg(quote_ident(a), ', ' order by o) into names
    from pg_proc p cross join lateral unnest(p.proargnames) with ordinality x(a, o) where p.oid = target;
  if names not like 'p_academy_id, p_lesson_id, p_session_id, %' then raise exception 'Unexpected save_my_content_progress arguments: %', names; end if;
  execute format('alter function %s rename to save_my_content_progress_before_finish', target);
  execute format($create$
create function public.save_my_content_progress(%s) returns jsonb
language plpgsql security definer set search_path = '' as $body$
declare scope jsonb; record_id uuid; v_assets uuid[]; was_watched boolean; result jsonb;
begin
  scope := edra_private.learning_student(p_academy_id, p_lesson_id);
  record_id := (scope->>'record')::uuid;
  v_assets := edra_private.lesson_explanation_assets(scope->'document');
  -- Serialize saves of one record and lesson so each sees the others' committed coverage.
  perform pg_advisory_xact_lock(hashtextextended('lesson-finish:' || record_id || ':' || p_lesson_id, 0));
  was_watched := edra_private.lesson_assets_watched(p_lesson_id, record_id, v_assets);
  result := public.save_my_content_progress_before_finish(%s);
  if not was_watched and edra_private.lesson_assets_watched(p_lesson_id, record_id, v_assets) then
    insert into edra_private.content_lesson_finishes(annual_record_id, lesson_id, assets, finished_at)
      values (record_id, p_lesson_id, v_assets, clock_timestamp()) on conflict do nothing;
  end if;
  return result;
end $body$;
$create$, pg_get_function_arguments(target), names);
  execute format('revoke all on function public.save_my_content_progress(%1$s), public.save_my_content_progress_before_finish(%1$s) from public, anon, authenticated',
    pg_get_function_identity_arguments(target));
  execute format('grant execute on function public.save_my_content_progress(%s) to authenticated', pg_get_function_identity_arguments(target));
end $wrap$;

-- Placement time -----------------------------------------------------------------------------------------
create table edra_private.student_placements (
  annual_record_id uuid primary key references public.annual_student_records(id),
  placed_at timestamptz
);
alter table edra_private.student_placements enable row level security;
revoke all on edra_private.student_placements from public, anon, authenticated;
insert into edra_private.student_placements(annual_record_id, placed_at)
  select id, case when version = 1 then created_at end from public.annual_student_records;

create function edra_private.record_student_placement() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into edra_private.student_placements values (new.id, new.created_at) on conflict do nothing;
  elsif (new.level_id, new.track_id) is distinct from (old.level_id, old.track_id) then
    insert into edra_private.student_placements values (new.id, clock_timestamp())
      on conflict (annual_record_id) do update set placed_at = excluded.placed_at;
  end if;
  return null;
end $$;
create trigger annual_student_records_placement after insert or update of level_id, track_id on public.annual_student_records
for each row execute function edra_private.record_student_placement();

-- Shared reads ---------------------------------------------------------------------------------------------
create function edra_private.staff_progress_record(p_academy uuid, p_record uuid) returns public.annual_student_records
language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records;
begin
  if auth.uid() is null or public.academy_role_for(p_academy) is null then raise exception 'forbidden'; end if;
  select * into r from public.annual_student_records where id = p_record and academy_id = p_academy;
  if not found then raise exception 'not_found'; end if;
  return r;
end $$;

-- Current placement-eligible published lessons plus lessons evidenced on the record.
create function edra_private.staff_progress_scope(r public.annual_student_records)
returns table(lesson_id uuid, in_placement boolean, regular boolean)
language sql stable security definer set search_path = '' as $$
  with placement as (
    select l.id, coalesce(c.optional_review, false) as optional_review
    from public.content_lessons l join public.content_programs p on p.id = l.program_id
    left join public.content_curriculum_placements c on c.lesson_id = l.id
    where l.academy_id = r.academy_id and p.academic_year_id = r.academic_year_id and l.state = 'published'
      and p.level_id = r.level_id and (p.track_id is null or p.track_id = r.track_id)
  ), evidence as (
    select t.lesson_id from public.counted_attendance a join public.session_taught_content t on t.session_id = a.session_id
      where a.annual_student_record_id = r.id and a.academy_id = r.academy_id
    union select unnest(x.lesson_ids) from public.counted_replacements x where x.annual_student_record_id = r.id and x.academy_id = r.academy_id
    union select w.lesson_id from edra_private.content_video_progress w where w.annual_record_id = r.id
    union select g.lesson_id from public.content_access_grants g where g.annual_record_id = r.id and g.academy_id = r.academy_id
    union select f.lesson_id from edra_private.content_lesson_finishes f where f.annual_record_id = r.id
  )
  select p.id, true, not p.optional_review from placement p
  union all
  select e.lesson_id, false, false from evidence e join public.content_lessons l on l.id = e.lesson_id and l.academy_id = r.academy_id
  where not exists (select 1 from placement p where p.id = e.lesson_id);
$$;

-- Viewing of the current release: status, first explanation open, current finish and dated history.
create function edra_private.staff_lesson_viewing(p_lesson uuid, p_record uuid, p_document jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_assets uuid[] := edra_private.lesson_explanation_assets(p_document); v_watched boolean; v_measurable boolean;
  v_opened timestamptz; v_partial boolean; v_finishes jsonb;
begin
  v_watched := edra_private.lesson_assets_watched(p_lesson, p_record, v_assets);
  select cardinality(v_assets) > 0 and coalesce(bool_and(a.duration_seconds is not null), false) into v_measurable
    from unnest(v_assets) x(id) left join public.content_assets a on a.id = x.id;
  select min(s.created_at) into v_opened from edra_private.content_progress_sessions s
    where s.annual_record_id = p_record and s.lesson_id = p_lesson and s.asset_id in (
      select (i->>'assetId')::uuid from public.content_revisions v cross join lateral jsonb_array_elements(v.document->'items') i
      where v.lesson_id = p_lesson and i->>'kind' = 'explanation');
  v_partial := v_opened is not null or exists(select 1 from edra_private.content_video_progress w
    where w.annual_record_id = p_record and w.lesson_id = p_lesson and w.asset_id = any(v_assets) and not isempty(w.watched));
  select coalesce(jsonb_agg(jsonb_build_object('at', f.finished_at, 'current', f.assets = v_assets) order by f.finished_at), '[]')
    into v_finishes from edra_private.content_lesson_finishes f where f.annual_record_id = p_record and f.lesson_id = p_lesson;
  return jsonb_build_object(
    'status', case when v_watched then 'watched' when not v_measurable then 'unavailable' when v_partial then 'partial' else 'none' end,
    'firstOpenedAt', v_opened,
    'finishedAt', (select f.finished_at from edra_private.content_lesson_finishes f
      where f.annual_record_id = p_record and f.lesson_id = p_lesson and f.assets = v_assets),
    'finishes', v_finishes);
end $$;

-- The live document for published lessons; otherwise the last published one.
create function edra_private.staff_lesson_document(p_lesson uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select v.document from public.content_lessons l join public.content_revisions v on v.lesson_id = l.id
  where l.id = p_lesson order by (v.revision = l.published_revision) desc, v.revision desc limit 1;
$$;

-- Progress (paged) -------------------------------------------------------------------------------------
create function public.staff_student_progress(p_academy_id uuid, p_record_id uuid, p_offset integer default 0, p_search text default '')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records; term text := lower(btrim(coalesce(p_search, ''))); result jsonb;
begin
  r := edra_private.staff_progress_record(p_academy_id, p_record_id);
  if p_offset is null or p_offset < 0 or p_offset > 100000 or char_length(term) > 200 then raise exception 'validation'; end if;
  with scope as materialized (
    select s.lesson_id, s.in_placement, s.regular, l.state, edra_private.staff_lesson_document(l.id) as document,
      (select min(v.published_at) from public.content_revisions v where v.lesson_id = l.id) as published_at, l.draft
    from edra_private.staff_progress_scope(r) s join public.content_lessons l on l.id = s.lesson_id
  ), named as (
    select *, coalesce(document->>'title', draft->>'title', '') as title from scope
  ), matched as (
    select * from named where term = '' or position(term in lower(title)) > 0
  ), page as (
    select * from matched order by published_at desc nulls last, lesson_id limit 24 offset p_offset
  )
  select jsonb_build_object('total', (select count(*) from matched), 'lessons', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.lesson_id, 'title', p.title, 'state', p.state, 'inPlacement', p.in_placement, 'regular', p.regular,
      'publishedAt', p.published_at,
      'access', edra_private.learning_state(r.id, p.lesson_id),
      'progress', case when p.document is not null then edra_private.content_lesson_progress(p.lesson_id, r.id, p.document) end,
      'viewing', edra_private.staff_lesson_viewing(p.lesson_id, r.id, p.document),
      'attendance', (select coalesce(jsonb_agg(jsonb_build_object('sessionId', a.session_id, 'title', s.schedule_title,
          'startedAt', a.session_started_at, 'status', a.status, 'mandatory', a.mandatory, 'expected', a.origin = 'expected',
          'replacementFor', (select x.original_session_id from public.counted_replacements x where x.annual_student_record_id = r.id
            and x.replacement_session_id = a.session_id and p.lesson_id = any(x.lesson_ids) limit 1),
          'replacedBy', (select x.replacement_session_id from public.counted_replacements x where x.annual_student_record_id = r.id
            and x.original_session_id = a.session_id and p.lesson_id = any(x.lesson_ids) limit 1))
          order by a.session_started_at, a.session_id), '[]')
        from public.counted_attendance a join public.sessions s on s.id = a.session_id
        where a.annual_student_record_id = r.id and a.academy_id = r.academy_id
          and exists (select 1 from public.session_taught_content t where t.session_id = a.session_id and t.lesson_id = p.lesson_id)),
      'submissions', (select coalesce(jsonb_agg(jsonb_build_object('itemId', i->>'id', 'kind', i->>'assessmentKind', 'submittedAt', d.at)
          order by d.at), '[]')
        from jsonb_array_elements(coalesce(p.document->'items', '[]')) i
        cross join lateral (select case when i->>'assessmentKind' = 'assignment' then
            (select min(x.received_at) from public.assignment_recipients x where x.assignment_id = (i->>'assessmentId')::uuid
              and x.annual_student_record_id = r.id and x.work_status in ('submitted', 'late') and x.received_at is not null)
          else (select min(x.submitted_at) from public.exam_submissions x
            where x.exam_id = edra_private.exam_reference(i->>'assessmentKind', i->>'assessmentId') and x.annual_student_record_id = r.id) end as at) d
        where i->>'kind' = 'assessment' and d.at is not null)
    ) order by p.published_at desc nulls last, p.lesson_id) from page p), '[]')) into result;
  return result;
end $$;

-- Online activity (whole record) ---------------------------------------------------------------------------
create function public.staff_student_activity(p_academy_id uuid, p_record_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records; result jsonb;
begin
  r := edra_private.staff_progress_record(p_academy_id, p_record_id);
  with scope as materialized (
    select s.lesson_id, s.in_placement, s.regular, l.state, edra_private.staff_lesson_document(l.id) as document
    from edra_private.staff_progress_scope(r) s join public.content_lessons l on l.id = s.lesson_id
  ), described as materialized (
    select s.*, edra_private.staff_lesson_viewing(s.lesson_id, r.id, s.document) as viewing,
      edra_private.learning_state(r.id, s.lesson_id) as access,
      -- When the current explanation set was first published.
      (select min(v.published_at) from public.content_revisions v where v.lesson_id = s.lesson_id
        and edra_private.lesson_explanation_assets(v.document) = edra_private.lesson_explanation_assets(s.document)) as entered_at
    from scope s
  ), backlog as (
    select * from described where regular and state = 'published' and viewing->>'status' not in ('watched', 'unavailable')
  ), grants as (
    select g.*, (select min(n.issued_at) from public.content_access_grants n where n.previous_grant_id = g.id) as succeeded_at,
      (select min(x.revoked_at) from public.content_access_revocations x where x.grant_id = g.id) as revoked_at
    from public.content_access_grants g where g.annual_record_id = r.id and g.academy_id = r.academy_id
  ), candidates as (
    select * from described d
    where d.viewing->>'firstOpenedAt' is not null or jsonb_array_length(d.viewing->'finishes') > 0
      or exists (select 1 from backlog b where b.lesson_id = d.lesson_id) or exists (select 1 from grants g where g.lesson_id = d.lesson_id)
  ), shown as (
    select * from candidates order by entered_at desc nulls last, lesson_id limit 1000
  )
  select jsonb_build_object(
    'placedAt', (select placed_at from edra_private.student_placements where annual_record_id = r.id),
    'learningStartedAt', (select y.student_learning_started_at from public.academic_years y where y.id = r.academic_year_id),
    'backlog', jsonb_build_object('total', (select count(*) from backlog),
      'locked', (select count(*) from backlog where access->>'status' = 'locked'),
      'expired', (select count(*) from backlog where access->>'status' = 'expired'),
      'revoked', (select count(*) from backlog where access->>'status' = 'revoked'),
      'unavailable', (select count(*) from described where regular and state = 'published' and viewing->>'status' = 'unavailable')),
    'truncated', (select count(*) from candidates) > 1000,
    'lessons', coalesce((select jsonb_agg(jsonb_build_object('id', d.lesson_id, 'title', coalesce(d.document->>'title', ''),
        'state', d.state, 'inPlacement', d.in_placement, 'regular', d.regular, 'enteredAt', d.entered_at,
        'access', d.access, 'viewing', d.viewing,
        'expiries', (select coalesce(jsonb_agg(g.expires_at order by g.expires_at), '[]') from grants g where g.lesson_id = d.lesson_id
          and g.expires_at <= clock_timestamp() and (g.succeeded_at is null or g.succeeded_at > g.expires_at)
          and (g.revoked_at is null or g.revoked_at > g.expires_at)),
        'revocations', (select coalesce(jsonb_agg(g.revoked_at order by g.revoked_at), '[]') from grants g where g.lesson_id = d.lesson_id
          and g.revoked_at is not null and g.revoked_at < g.expires_at and (g.succeeded_at is null or g.succeeded_at > g.revoked_at)))
      order by d.entered_at desc nulls last, d.lesson_id) from shown d), '[]')) into result;
  return result;
end $$;

revoke all on function edra_private.reject_finish_change(), edra_private.lesson_explanation_assets(jsonb),
  edra_private.lesson_assets_watched(uuid, uuid, uuid[]),
  edra_private.record_student_placement(), edra_private.staff_progress_record(uuid, uuid),
  edra_private.staff_progress_scope(public.annual_student_records), edra_private.staff_lesson_viewing(uuid, uuid, jsonb),
  edra_private.staff_lesson_document(uuid),
  public.staff_student_progress(uuid, uuid, integer, text), public.staff_student_activity(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.staff_student_progress(uuid, uuid, integer, text), public.staff_student_activity(uuid, uuid) to authenticated;

commit;
