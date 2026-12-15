-- Student Home and ID reads for the native student API (GET /api/v1/student/home and /ids).
--
-- * public.list_my_student_cards(): one ID card per connected academy, in list_my_student_academies
--   order: academy identity with its banner artwork, the open year, the same access state as
--   list_my_student_academies, the current record's name, level, track, group and participation type,
--   and `studentCode`. The code is the one attendance check-in by code would accept now
--   (edra_private.check_in_attendance_by_code): codes enabled for the academy, the record's unretired
--   assignment, record not archived, assignment level and year still the record's, and the string never
--   issued to another student of the academy (an ambiguous string is refused by the scanner). Otherwise
--   null; no code is invented. The card stays available during suspension and before learning starts.
--   Closed years and other accounts' records are never read. No reason, contact or staff data.
-- * public.list_my_curriculum_units(academy): the top-level curriculum sections (units) that contain
--   at least one published lesson of the caller's My lessons scope (edra_private.my_curriculum_rows,
--   the curriculum read's single eligibility source), with their name and artwork. Needs learning
--   access like the curriculum read: student_unavailable while suspended, before the start, or without a
--   current record.
-- Both are read-only SECURITY DEFINER functions scoped to auth.uid(), execute-only for authenticated.
-- No table, policy or data changes.
begin;

create function edra_private.my_scannable_code(p_record_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select a.code
  from public.annual_student_records r
  join public.student_code_assignments a on a.annual_student_record_id = r.id and a.academy_id = r.academy_id
  join public.student_code_settings s on s.academy_id = a.academy_id and s.enabled
  where r.id = p_record_id and r.archived_at is null and a.retired_at is null
    and a.level_id = r.level_id and a.academic_year_id = r.academic_year_id
    and (select count(distinct o.academy_student_profile_id) from public.student_code_assignments o
      where o.academy_id = a.academy_id and o.code = a.code) = 1
$$;

create function public.list_my_student_cards() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'academy', jsonb_build_object('id', a.id, 'name', a.name, 'slug', a.slug, 'icon', a.icon,
      'bannerArtwork', a.banner_artwork, 'bannerColor', a.banner_color),
    'startYear', y.start_year,
    'access', case
      when r.id is null then 'no_current_year'
      when edra_private.student_access_suspended(r, p) then 'suspended'
      when y.student_learning_started_at is null then 'not_started'
      else 'active'
    end,
    'record', case when r.id is null then null else jsonb_build_object(
      'fullName', r.full_name,
      'levelName', (select gl.name from public.global_levels gl where gl.id = r.level_id),
      'trackName', (select t.name from public.academy_tracks t where t.id = r.track_id),
      'groupName', (select g.name from public.groups g where g.id = r.primary_group_id),
      'participationType', r.participation_type
    ) end,
    'studentCode', case when r.id is null then null else edra_private.my_scannable_code(r.id) end
  ) order by lower(a.name), a.id), '[]'::jsonb)
  from public.academy_student_profiles p
  join public.academies a on a.id = p.academy_id
  left join public.academic_years y on y.academy_id = p.academy_id and y.closed_at is null
  left join public.annual_student_records r on r.academy_student_profile_id = p.id and r.academic_year_id = y.id
  where auth.uid() is not null and edra_auth.session_allowed() and p.user_id = auth.uid();
$$;

create function public.list_my_curriculum_units(p_academy_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare year_id uuid; record_id uuid;
begin
  if edra_auth.session_allowed() is not true or auth.uid() is null then raise exception 'student_unavailable'; end if;
  if p_academy_id is null then raise exception 'validation'; end if;
  select id into year_id from public.academic_years where academy_id = p_academy_id and closed_at is null;
  record_id := edra_private.student_caller_record(p_academy_id, year_id);
  if record_id is null then raise exception 'student_unavailable'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'artwork', s.artwork, 'artworkColor', s.artwork_color) order by s.id)
    from public.content_curriculum_sections s
    where s.academy_id = p_academy_id and s.id in (
      select (v.path -> 0 ->> 'id')::uuid from edra_private.my_curriculum_rows(p_academy_id, record_id, false) v
      where v.published and jsonb_array_length(v.path) > 0)
  ), '[]'::jsonb);
end $$;

revoke all on function edra_private.my_scannable_code(uuid) from public, anon, authenticated;
revoke all on function public.list_my_student_cards() from public, anon;
revoke all on function public.list_my_curriculum_units(uuid) from public, anon;
grant execute on function public.list_my_student_cards() to authenticated;
grant execute on function public.list_my_curriculum_units(uuid) to authenticated;

commit;
