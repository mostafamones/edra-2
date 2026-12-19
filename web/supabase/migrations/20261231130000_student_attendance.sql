-- Student attendance reads the same official marks and replacement projection as staff.
-- The caller's current-year identity is derived here even when invoked outside the bearer API.
begin;

create function public.list_my_student_attendance(
  p_academy_id uuid, p_period text default '30_days', p_session_id uuid default null, p_schedule_id uuid default null,
  p_starts_at timestamptz default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r public.annual_student_records;
  today date := (now() at time zone 'Africa/Cairo')::date;
  after_date date;
  can_learn boolean;
  found_class jsonb;
  materials jsonb := '[]'::jsonb;
begin
  if p_academy_id is null or p_period is null or p_period not in ('30_days', '90_days', 'academic_year')
    or (p_session_id is not null and p_schedule_id is not null) or (p_starts_at is not null and p_schedule_id is null) then
    raise exception 'validation';
  end if;
  if public.is_staff_account() then raise exception 'student_unavailable'; end if;
  r := edra_private.my_current_record(p_academy_id);
  if r.id is null or r.participation_type <> 'in_person' then raise exception 'student_unavailable'; end if;

  if p_session_id is null and p_schedule_id is null then
    after_date := case p_period when '30_days' then today - 29 when '90_days' then today - 89 end;
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'sessionId', s.id, 'title', coalesce(n.name, s.schedule_title), 'startsAt', s.started_at,
        'status', a.status, 'mandatory', a.mandatory, 'expected', a.origin = 'expected',
        'replacementFor', coalesce((
          select jsonb_agg(x.original_started_at order by x.original_started_at, x.original_session_id)
          from public.counted_replacements x where x.annual_student_record_id = r.id and x.replacement_session_id = s.id
        ), '[]'::jsonb),
        'madeUp', exists (
          select 1 from public.counted_replacements x where x.annual_student_record_id = r.id and x.original_session_id = s.id
        )
      ) order by s.started_at desc, s.id)
      from public.counted_attendance a
      join public.sessions s on s.id = a.session_id
      left join public.schedule_occurrence_names n on n.schedule_id = s.schedule_id
        and n.occurs_on = (s.started_at at time zone 'Africa/Cairo')::date
      where a.academy_id = r.academy_id and a.academic_year_id = r.academic_year_id and a.annual_student_record_id = r.id
        and a.status <> 'unknown' and (after_date is null or s.started_at >= after_date::timestamp at time zone 'Africa/Cairo')
    ), '[]'::jsonb);
  end if;

  can_learn := edra_private.student_caller_record(r.academy_id, r.academic_year_id) is not distinct from r.id;
  if p_schedule_id is not null then
    if not can_learn then raise exception 'not_found'; end if;
    -- Resolve the exact Home occurrence when provided. A bare schedule ID opens its next occurrence.
    select jsonb_build_object(
      'sessionId', null, 'scheduleId', p_schedule_id, 'title', p->>'title',
      'startsAt', coalesce(p_starts_at, ((p->>'day')::date + (p->>'startsAt')::time) at time zone 'Africa/Cairo'),
      'endsAt', ((p->>'day')::date + (p->>'endsAt')::time) at time zone 'Africa/Cairo',
      'location', p->'location', 'status', null, 'state', 'planned', 'mandatory', p->'mandatory',
      'related', '[]'::jsonb, 'materials', '[]'::jsonb
    ) into found_class
    from jsonb_array_elements(public.list_my_classes(r.academy_id, today, today + 6)->'planned') p
    where p->>'scheduleId' = p_schedule_id::text
      and case when p_starts_at is null then (((p->>'day')::date + (p->>'endsAt')::time) at time zone 'Africa/Cairo') > now()
        else date_trunc('minute', (p->>'day')::date + (p->>'startsAt')::time) = (p_starts_at at time zone 'Africa/Cairo')
      end
    order by p->>'day', p->>'startsAt' limit 1;
    if found_class is null then raise exception 'not_found'; end if;
    return found_class;
  end if;

  select jsonb_build_object(
    'sessionId', s.id, 'scheduleId', null, 'title', coalesce(n.name, s.schedule_title),
    'startsAt', s.started_at, 'endsAt', coalesce(s.ended_at, s.auto_end_at), 'location', s.location,
    'status', a.status, 'state', case when s.state = 'live' and s.auto_end_at > now() then 'live' else 'ended' end, 'mandatory', s.mandatory
  ) into found_class
  from public.sessions s
  join public.session_roster_entries e on e.session_id = s.id and e.annual_student_record_id = r.id
  left join public.counted_attendance a on a.session_id = s.id and a.annual_student_record_id = r.id and a.status <> 'unknown'
  left join public.schedule_occurrence_names n on n.schedule_id = s.schedule_id
    and n.occurs_on = (s.started_at at time zone 'Africa/Cairo')::date
  where s.id = p_session_id and s.academy_id = r.academy_id and s.academic_year_id = r.academic_year_id
    and s.archived_at is null and (can_learn or a.status is not null);
  if found_class is null then raise exception 'not_found'; end if;

  -- Work with the frozen titles that are part of the student's own official class record. Never
  -- attach an ID, URL or new publication title unless the lesson meets current learning access.
  if found_class->>'status' is not null then
    with taught as materialized (
      select t.lesson_id, t.title, t.position, exists (
        select 1 from public.counted_replacements x where x.annual_student_record_id = r.id
          and x.original_session_id = p_session_id and t.lesson_id = any (x.lesson_ids)
      ) as made_up
      from public.session_taught_content t where t.session_id = p_session_id and (can_learn or exists (
        select 1 from public.counted_replacements x where x.annual_student_record_id = r.id
          and x.original_session_id = p_session_id
      ))
    ), lessons as (
      select v.lesson_id, v.title, v.path -> 0 ->> 'id' as unit_id
      from edra_private.my_curriculum_rows(r.academy_id, r.id, false) v
      join taught t on t.lesson_id = v.lesson_id
      where can_learn and v.published and v.access->>'status' = 'active'
        and edra_private.lesson_order_blocker(r.academy_id, v.lesson_id, r.id) is null
    )
    select coalesce(jsonb_agg(jsonb_build_object('title', t.title, 'madeUp', t.made_up,
      'lesson', case when l.lesson_id is not null then jsonb_build_object('id', l.lesson_id, 'title', l.title, 'unitId', l.unit_id) end
    ) order by t.position), '[]'::jsonb) into materials
    from taught t left join lessons l on l.lesson_id = t.lesson_id;
  end if;

  return found_class || jsonb_build_object('materials', materials, 'related', coalesce((
    select jsonb_agg(jsonb_build_object(
      'sessionId', s.id, 'title', coalesce(n.name, s.schedule_title), 'startsAt', s.started_at, 'status', a.status,
      'relationship', case when x.original_session_id = p_session_id then 'replacement' else 'original' end
    ) order by s.started_at, s.id)
    from public.counted_replacements x
    join public.sessions s on s.id = case when x.original_session_id = p_session_id then x.replacement_session_id else x.original_session_id end
    join public.counted_attendance a on a.session_id = s.id and a.annual_student_record_id = r.id
    left join public.schedule_occurrence_names n on n.schedule_id = s.schedule_id
      and n.occurs_on = (s.started_at at time zone 'Africa/Cairo')::date
    where x.academy_id = r.academy_id and x.academic_year_id = r.academic_year_id and x.annual_student_record_id = r.id
      and (x.original_session_id = p_session_id or x.replacement_session_id = p_session_id)
  ), '[]'::jsonb));
end $$;

revoke all on function public.list_my_student_attendance(uuid, text, uuid, uuid, timestamptz) from public, anon;
grant execute on function public.list_my_student_attendance(uuid, text, uuid, uuid, timestamptz) to authenticated;
commit;
