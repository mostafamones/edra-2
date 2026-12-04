-- The parent report's attendance blocks show the 20 most recent classes.
create or replace function edra_private.parent_report(r public.annual_student_records) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  in_person boolean := r.participation_type = 'in_person';
  results jsonb; attendance jsonb := null; latest jsonb; learning jsonb; week_end date; report_until timestamptz;
begin
  select coalesce(jsonb_agg(x), '[]'::jsonb) into results from edra_private.parent_report_results(r.id) x;

  if in_person then
    -- The last eight weeks up to today, or up to the end of a closed year.
    select least(now(), ((y.ends_on + 1)::timestamp at time zone 'Africa/Cairo')) into strict report_until
    from public.academic_years y where y.id = r.academic_year_id;
    week_end := edra_private.parent_report_week(report_until);
    select jsonb_build_object(
      'present', count(*) filter (where c.status = 'present'), 'late', count(*) filter (where c.status = 'late'),
      'absent', count(*) filter (where c.status = 'absent'), 'excused', count(*) filter (where c.status = 'excused'),
      'rate', case when count(*) filter (where c.status in ('present', 'late', 'absent')) > 0 then
        round(count(*) filter (where c.status in ('present', 'late'))::numeric
          / count(*) filter (where c.status in ('present', 'late', 'absent')) * 100, 4) end,
      'recoveries', (select count(*) from public.counted_replacements x where x.annual_student_record_id = r.id),
      'weeks', (select jsonb_agg(jsonb_build_object('weekStart', w,
          'attended', (select count(*) from public.counted_attendance a where a.annual_student_record_id = r.id and a.mandatory
            and a.status in ('present', 'late') and edra_private.parent_report_week(a.session_started_at) = w),
          'absent', (select count(*) from public.counted_attendance a where a.annual_student_record_id = r.id and a.mandatory
            and a.status = 'absent' and edra_private.parent_report_week(a.session_started_at) = w)) order by w)
        from generate_series((week_end - 49)::timestamp, week_end::timestamp, interval '7 days') g(t), lateral (select g.t::date as w) d),
      'history', edra_private.parent_report_attendance(r.id, null, null, 20))
    into attendance
    from public.counted_attendance c where c.annual_student_record_id = r.id and c.mandatory;
  end if;

  select coalesce(jsonb_agg(e.item order by e.at desc), '[]'::jsonb) into latest from (
    select * from (
      select c.published_at as at, jsonb_build_object('kind', 'attendance', 'at', c.published_at, 'id', c.session_id,
          'title', s.schedule_title, 'date', c.session_started_at, 'status', c.status, 'mandatory', c.mandatory) as item
        from public.counted_attendance c join public.sessions s on s.id = c.session_id
        where in_person and c.annual_student_record_id = r.id and c.status <> 'unknown'
      union all
      select x.recorded_at, jsonb_build_object('kind', 'recovery', 'at', x.recorded_at, 'id', x.id, 'title', s.schedule_title,
          'date', x.original_started_at, 'units', cardinality(x.unit_ids))
        from public.counted_replacements x join public.sessions s on s.id = x.original_session_id
        where in_person and x.annual_student_record_id = r.id
      union all
      select (j->>'updatedAt')::timestamptz, jsonb_build_object('kind', 'result', 'at', j->'updatedAt', 'id', j->'id') || j
        from jsonb_array_elements(results) j
    ) a order by at desc limit 8
  ) e;

  with eligible as materialized (
    select u.id, v.document, v.published_at, edra_private.learning_state(r.id, u.id) as access,
      edra_private.content_unit_progress(u.id, r.id, v.document) as progress
    from public.content_units u join public.content_programs p on p.id = u.program_id
    join public.content_revisions v on v.unit_id = u.id and v.revision = u.published_revision
    -- The eligible scope of public.staff_student_learning, without its page limit.
    where u.academy_id = r.academy_id and p.academic_year_id = r.academic_year_id
      and u.state = 'published' and p.level_id = r.level_id and (p.track_id is null or p.track_id = r.track_id)
  )
  select jsonb_build_object('total', count(*),
    'completed', count(*) filter (where (progress->>'total')::int > 0 and (progress->>'completed')::int = (progress->>'total')::int),
    'units', coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', document->>'title', 'access', access->>'status',
      'completedItems', (progress->>'completed')::int, 'totalItems', (progress->>'total')::int) order by published_at desc, id), '[]'::jsonb))
  into learning from eligible;

  return jsonb_build_object(
    'student', jsonb_build_object('name', r.full_name, 'participation', r.participation_type),
    'academy', (select jsonb_build_object('name', a.name, 'icon', a.icon) from public.academies a where a.id = r.academy_id),
    'year', (select jsonb_build_object('startYear', y.start_year, 'closed', y.closed_at is not null) from public.academic_years y where y.id = r.academic_year_id),
    'latest', latest,
    'attendance', attendance,
    'results', (select coalesce(jsonb_agg(j order by (j->>'announcedAt')::timestamptz, j->>'id'), '[]'::jsonb) from jsonb_array_elements(results) j),
    'learning', learning);
end $$;

