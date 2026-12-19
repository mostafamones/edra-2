-- An atomic snapshot of the caller's current-year Results for native clients.
-- Keep official history aligned with the portal. Only the active student's eligible work can
-- contribute pending submissions or offer a destination. Result records alone grant no Work access.
begin;

create function public.list_my_student_results(p_academy_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  at_now timestamptz := statement_timestamp();
begin
  if auth.uid() is null or edra_auth.session_allowed() is not true or public.is_staff_account() then
    raise exception 'student_unavailable';
  end if;
  if p_academy_id is not null and not exists (
    select 1 from public.academy_student_profiles p
    where p.user_id = auth.uid() and p.academy_id = p_academy_id
  ) then raise exception 'academy_not_found'; end if;

  return (
    with academies as materialized (
      select (a->>'id')::uuid as id, a->>'name' as name, a->>'access' as access
      from jsonb_array_elements(public.list_my_student_academies()) a
      where p_academy_id is null or (a->>'id')::uuid = p_academy_id
    ), scope as materialized (
      select a.*, r.id as record_id, r.academic_year_id, r.level_id, r.track_id, y.starts_on,
        edra_private.student_caller_record(a.id, y.id) is not distinct from r.id as work_allowed
      from academies a
      join lateral edra_private.my_current_record(a.id) r on r.id is not null
      join public.academic_years y on y.id = r.academic_year_id
    ), assignments as materialized (
      select a.id, a.title, s.id as academy_id, x.published_revision, online.submitted_at as online_at,
        coalesce(online.submitted_at, x.received_at) as received_at
      from scope s
      join public.assignment_recipients x on x.annual_student_record_id = s.record_id
      join public.assignments a on a.id = x.assignment_id
      left join public.assignment_online_submissions online on online.assignment_id = a.id and online.record_id = s.record_id
      where s.work_allowed and a.state <> 'archived' and edra_private.assignment_ready(a.id)
        and (x.published_revision > 0 or online.submitted_at is not null or x.work_status in ('submitted', 'late'))
        and not exists (
          select 1 from public.content_lessons u join public.content_programs p on p.id = u.program_id
          where u.id = edra_private.assignment_lesson(a.id)
            and (p.academic_year_id <> s.academic_year_id or p.level_id <> s.level_id
              or (p.track_id is not null and p.track_id is distinct from s.track_id)
              or coalesce(edra_private.learning_state(s.record_id, u.id)->>'status', '') not in ('active', 'expired'))
        )
    ), exams as materialized (
      select z.id, z.title, s.id as academy_id, w.published_revision, submission.submitted_at,
        edra_private.exam_solutions_available(z, s.record_id, at_now) as review_released
      from scope s
      join public.exam_work w on w.annual_student_record_id = s.record_id
      join public.exams z on z.id = w.exam_id
      join public.exam_submissions submission on submission.id = w.accepted_submission_id
      where s.work_allowed and z.archived_at is null
        and edra_private.my_exam_discoverable(z, edra_private.exam_phase(z, at_now), s.record_id)
    ), items as (
      select official.item || jsonb_build_object(
        'academyId', s.id, 'status', 'published',
        'submittedAt', coalesce(a.online_at, z.submitted_at),
        'openWork', coalesce(a.id, z.id) is not null,
        'review', case
          when official.item->>'kind' = 'assignment' then 'not_applicable'
          when z.id is null then 'unavailable'
          when z.review_released then 'released'
          else 'locked'
        end
      ) as item
      from scope s
      cross join lateral jsonb_array_elements(public.list_my_results(s.id)->'items') official(item)
      left join assignments a on official.item->>'kind' = 'assignment' and a.academy_id = s.id and a.id = (official.item->>'id')::uuid
      left join exams z on official.item->>'kind' = 'exam' and z.academy_id = s.id and z.id = (official.item->>'id')::uuid
      union all
      select jsonb_build_object(
        'id', a.id, 'title', a.title, 'academyId', a.academy_id, 'kind', 'assignment', 'status', 'pending',
        'submittedAt', a.received_at, 'openWork', a.online_at is not null, 'review', 'not_applicable'
      )
      from assignments a where a.published_revision = 0 and a.received_at is not null
      union all
      select jsonb_build_object(
        'id', z.id, 'title', z.title, 'academyId', z.academy_id, 'kind', 'exam', 'status', 'pending',
        'submittedAt', z.submitted_at, 'openWork', true, 'review', 'locked'
      )
      from exams z where z.published_revision = 0
    )
    select jsonb_build_object(
      'today', (at_now at time zone 'Africa/Cairo')::date,
      'academies', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.name, 'access', a.access, 'startsOn', s.starts_on
      ) order by lower(a.name), a.id) from academies a left join scope s on s.id = a.id), '[]'::jsonb),
      'items', coalesce((select jsonb_agg(item) from items), '[]'::jsonb)
    )
  );
end $$;

revoke all on function public.list_my_student_results(uuid) from public, anon;
grant execute on function public.list_my_student_results(uuid) to authenticated;

commit;
