-- Each connected academy also reports the current record's participation type, so the portal can hide
-- Attendance from online-only students. Null when there is no current-year record. Read-only.
begin;

create or replace function public.list_my_student_academies()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'slug', a.slug, 'icon', a.icon,
    'participationType', r.participation_type,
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

commit;
