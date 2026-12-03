-- Student portal reads: the caller's own Calendar events, official current-year results and finalized
-- attendance, plus each connected academy's access state for the portal header.
--
-- Classes: planned occurrences of active schedules matching the current in-person, non-archived record
-- (the session roster rule), from today within the open year; a non-archived session of that schedule
-- on the same Cairo date replaces its plans. Sessions the record is on the roster of are shown with
-- their actual times. Assessment dates reuse the student list visibility rules and need learning access.
-- Results and attendance need only the caller's own current-year record, so they stay readable during
-- manual or archival suspension; closed years are not read. No private marks, unannounced corrections,
-- part scores or exam revision history are returned. All functions are read-only.
begin;

-- The caller's current open-year record in an academy, regardless of suspension or archival.
create function edra_private.my_current_record(p_academy_id uuid) returns public.annual_student_records
language sql stable security definer set search_path = '' as $$
  select r.* from public.academy_student_profiles p
  join public.annual_student_records r on r.academy_student_profile_id = p.id
  join public.academic_years y on y.id = r.academic_year_id and y.academy_id = p.academy_id and y.closed_at is null
  where auth.uid() is not null and edra_auth.session_allowed() and p.academy_id = p_academy_id and p.user_id = auth.uid();
$$;

create or replace function public.list_my_student_academies()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'slug', a.slug, 'icon', a.icon,
    'access', case
      when r.id is null then 'no_current_year'
      when edra_private.student_access_suspended(r, p) then 'suspended'
      when y.student_learning_started_at is null then 'not_started'
      else 'active'
    end) order by lower(a.name), a.id), '[]'::jsonb)
  from public.academy_student_profiles p
  join public.academies a on a.id = p.academy_id
  left join public.academic_years y on y.academy_id = p.academy_id and y.closed_at is null
  left join public.annual_student_records r on r.academy_student_profile_id = p.id and r.academic_year_id = y.id
  where edra_auth.session_allowed() and p.user_id = auth.uid();
$$;

create function public.list_my_classes(p_academy_id uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  r public.annual_student_records;
  y public.academic_years;
  today date := (clock_timestamp() at time zone 'Africa/Cairo')::date;
begin
  if p_academy_id is null or p_from is null or p_to is null or p_to < p_from or p_to - p_from > 42 then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  r := edra_private.my_current_record(p_academy_id);
  if r.id is null then raise exception using errcode = 'P0001', message = 'student_unavailable'; end if;
  select * into strict y from public.academic_years where id = r.academic_year_id;
  return jsonb_build_object(
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'scheduleId', s.schedule_id,
        'title', coalesce(n.name, s.schedule_title), 'startedAt', s.started_at, 'endsAt', coalesce(s.ended_at, s.auto_end_at),
        'live', s.state = 'live', 'location', s.location, 'mandatory', s.mandatory) order by s.started_at, s.id)
      from public.session_roster_entries e
      join public.sessions s on s.id = e.session_id
      left join public.schedule_occurrence_names n on n.schedule_id = s.schedule_id
        and n.occurs_on = (s.started_at at time zone 'Africa/Cairo')::date
      -- The day before covers overnight sessions.
      where e.annual_student_record_id = r.id and s.archived_at is null
        and (s.started_at at time zone 'Africa/Cairo')::date between p_from - 1 and p_to), '[]'::jsonb),
    'planned', coalesce((select jsonb_agg(jsonb_build_object('scheduleId', x.id, 'title', x.title, 'day', x.day,
        'startsAt', x.starts_at, 'endsAt', x.ends_at, 'location', x.location, 'mandatory', x.mandatory)
        order by x.day, x.starts_at, x.id)
      from (
        select sc.id, coalesce(n.name, sc.title) as title, d.day, o.starts_at, o.ends_at, sc.location, sc.mandatory
        from public.schedules sc
        cross join lateral (select g::date as day from generate_series(greatest(p_from, today, y.starts_on), least(p_to, y.ends_on), interval '1 day') g) d
        join lateral (
          select sl.starts_at, sl.ends_at from public.schedule_slots sl
            where sc.kind = 'recurring' and sl.schedule_id = sc.id and sl.weekday = extract(isodow from d.day)
          union all
          select ss.starts_at, ss.ends_at from public.schedule_sessions ss
            where sc.kind = 'one_off' and ss.schedule_id = sc.id and ss.occurs_on = d.day
        ) o on true
        left join public.schedule_occurrence_names n on n.schedule_id = sc.id and n.occurs_on = d.day
        where sc.academy_id = r.academy_id and sc.academic_year_id = r.academic_year_id and sc.archived_at is null
          and r.archived_at is null and r.participation_type = 'in_person'
          and case sc.audience
            when 'group' then sc.group_id = r.primary_group_id
            when 'level' then sc.level_id = r.level_id
            when 'program' then sc.level_id = r.level_id and sc.track_id = r.track_id
          end
          and not exists (select 1 from public.sessions s where s.schedule_id = sc.id and s.archived_at is null
            and (s.started_at at time zone 'Africa/Cairo')::date = d.day)
      ) x), '[]'::jsonb)
  );
end $$;

create function public.list_my_assessment_dates(p_academy_id uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  year_id uuid;
  record_id uuid;
  r public.annual_student_records;
  at_now timestamptz := clock_timestamp();
begin
  if auth.uid() is null or edra_auth.session_allowed() is not true then raise exception using errcode = 'P0001', message = 'student_unavailable'; end if;
  if p_academy_id is null or p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '44 days' then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  select id into year_id from public.academic_years where academy_id = p_academy_id and closed_at is null;
  record_id := edra_private.student_caller_record(p_academy_id, year_id);
  if record_id is null then raise exception using errcode = 'P0001', message = 'student_unavailable'; end if;
  select * into strict r from public.annual_student_records where id = record_id;
  return jsonb_build_object(
    -- Same visibility as list_my_assignments.
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'dueAt', x.due_at) order by x.due_at, x.id)
      from public.assignments x
      where x.academy_id = p_academy_id and x.academic_year_id = year_id and x.state <> 'archived' and edra_private.assignment_ready(x.id)
        and x.due_at >= p_from and x.due_at < p_to
        and (edra_private.assignment_matches_record(x, r)
          or exists (select 1 from public.assignment_recipients w where w.assignment_id = x.id and w.annual_student_record_id = r.id))
        and not exists (select 1 from public.content_units u join public.content_programs p on p.id = u.program_id
          where u.id = edra_private.assignment_unit(x.id) and (p.level_id <> r.level_id or (p.track_id is not null and p.track_id is distinct from r.track_id)))
      ), '[]'::jsonb),
    -- Same visibility as list_my_exams; the window is the exam's availability, not an attempt timer.
    'exams', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'title', z.title, 'opensAt', z.opens_at, 'closesAt', w.closes_at)
        order by z.opens_at, z.id)
      from public.exams z
      cross join lateral (select coalesce(least(z.actual_closes_at, z.offering_closed_at), z.closes_at) as closes_at) w
      where z.academy_id = p_academy_id and z.academic_year_id = year_id and z.opens_at is not null and z.opens_at < p_to
        and coalesce(w.closes_at, z.opens_at) >= p_from
        and edra_private.my_exam_discoverable(z, edra_private.exam_phase(z, at_now), record_id)
      ), '[]'::jsonb)
  );
end $$;

create function public.list_my_results(p_academy_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records;
begin
  if p_academy_id is null then raise exception using errcode = 'P0001', message = 'validation'; end if;
  r := edra_private.my_current_record(p_academy_id);
  if r.id is null then raise exception using errcode = 'P0001', message = 'student_unavailable'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(i.item order by i.at desc, i.item->>'id') from (
    -- The latest announced revision only; the first announcement dates the result.
    select coalesce(p.published_at, f.published_at) as at, jsonb_build_object('kind', 'assignment', 'id', a.id, 'title', a.title,
      'total', p.total::text, 'maxScore', p.max_score::text, 'feedback', nullif(btrim(p.feedback), ''),
      'publishedAt', f.published_at, 'correctedAt', case when p.revision > 1 then p.published_at end) as item
    from public.assignment_recipients x
    join public.assignments a on a.id = x.assignment_id and a.state <> 'archived'
    join public.assignment_result_publications p on p.assignment_id = x.assignment_id
      and p.annual_student_record_id = x.annual_student_record_id and p.revision = x.published_revision
    join public.assignment_result_publications f on f.assignment_id = x.assignment_id
      and f.annual_student_record_id = x.annual_student_record_id and f.revision = 1
    where x.annual_student_record_id = r.id
    union all
    -- Exam results are total-only, as on the exam page.
    select p.published_at, jsonb_build_object('kind', 'exam', 'id', z.id, 'title', z.title,
      'total', p.total::text, 'maxScore', p.max_score::text, 'feedback', null,
      'publishedAt', f.published_at, 'correctedAt', case when p.revision > 1 then p.published_at end)
    from public.exam_work w
    join public.exams z on z.id = w.exam_id and z.archived_at is null
    join public.exam_result_publications p on p.exam_id = w.exam_id
      and p.annual_student_record_id = w.annual_student_record_id and p.revision = w.published_revision
    join public.exam_result_publications f on f.exam_id = w.exam_id
      and f.annual_student_record_id = w.annual_student_record_id and f.revision = 1
    where w.annual_student_record_id = r.id
  ) i), '[]'::jsonb));
end $$;

create function public.list_my_attendance(p_academy_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records;
begin
  if p_academy_id is null then raise exception using errcode = 'P0001', message = 'validation'; end if;
  r := edra_private.my_current_record(p_academy_id);
  if r.id is null then raise exception using errcode = 'P0001', message = 'student_unavailable'; end if;
  -- Finalized values of non-archived sessions, as counted_attendance; Unknown is not a record.
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('sessionId', s.id,
      'title', coalesce(n.name, s.schedule_title), 'startedAt', s.started_at, 'status', a.published_status,
      'mandatory', s.mandatory, 'origin', e.origin) order by s.started_at desc, s.id)
    from public.attendance_records a
    join public.sessions s on s.id = a.session_id and s.archived_at is null
    join public.session_roster_entries e on e.session_id = a.session_id and e.annual_student_record_id = a.annual_student_record_id
    left join public.schedule_occurrence_names n on n.schedule_id = s.schedule_id
      and n.occurs_on = (s.started_at at time zone 'Africa/Cairo')::date
    where a.annual_student_record_id = r.id and a.published_status is not null and a.published_status <> 'unknown'), '[]'::jsonb));
end $$;

revoke all on function edra_private.my_current_record(uuid) from public, anon, authenticated;
revoke all on function public.list_my_classes(uuid, date, date), public.list_my_assessment_dates(uuid, timestamptz, timestamptz),
  public.list_my_results(uuid), public.list_my_attendance(uuid) from public, anon;
grant execute on function public.list_my_classes(uuid, date, date), public.list_my_assessment_dates(uuid, timestamptz, timestamptz),
  public.list_my_results(uuid), public.list_my_attendance(uuid) to authenticated;
commit;
