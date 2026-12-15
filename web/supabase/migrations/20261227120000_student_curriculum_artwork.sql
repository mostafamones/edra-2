-- Student curriculum artwork: a caller-scoped read of the artwork ids the student lesson library may show.
--
-- * public.list_my_curriculum_artwork(academy, scope) authorizes exactly like list_my_lesson_curriculum
--   (session, the caller's own non-suspended record in the open, started year) and reuses the single
--   eligibility source edra_private.my_curriculum_rows for the requested scope (`mine` or `all`).
-- * It returns the academy banner artwork, the own artwork of sections that are ancestors of a lesson visible in
--   that scope, and the own artwork of visible published lessons. Upcoming first publications contribute only
--   their ancestor sections (already projected by the curriculum read), never their own artwork. Sections and
--   lessons without artwork are omitted; inheritance is resolved by the application.
-- * Artwork ids and colors are decorative catalog references. The application validates ids against the bundled
--   catalog and treats unknown ids as no artwork.
-- No table, policy or data changes.
begin;

create function public.list_my_curriculum_artwork(p_academy_id uuid, p_scope text default 'mine')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare year_id uuid; record_id uuid; result jsonb;
begin
  if edra_auth.session_allowed() is not true or auth.uid() is null then raise exception 'student_unavailable'; end if;
  if p_scope is null or p_scope not in ('mine', 'all') then raise exception 'validation'; end if;
  select id into year_id from public.academic_years where academy_id = p_academy_id and closed_at is null;
  record_id := edra_private.student_caller_record(p_academy_id, year_id);
  if record_id is null then raise exception 'student_unavailable'; end if;
  with visible as (
    select v.lesson_id, v.path, v.published from edra_private.my_curriculum_rows(p_academy_id, record_id, p_scope = 'all') v
  ), ancestors as (
    select distinct (s ->> 'id')::uuid as id from visible v cross join lateral jsonb_array_elements(v.path) s
  )
  select jsonb_build_object(
    'academy', (select jsonb_build_object('artwork', a.banner_artwork, 'color', a.banner_color) from public.academies a where a.id = p_academy_id),
    'sections', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'artwork', c.artwork, 'color', c.artwork_color) order by c.id)
      from public.content_curriculum_sections c join ancestors x on x.id = c.id
      where c.academy_id = p_academy_id and c.artwork is not null), '[]'::jsonb),
    'lessons', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'artwork', u.artwork, 'color', u.artwork_color) order by u.id)
      from public.content_lessons u join visible v on v.lesson_id = u.id and v.published
      where u.academy_id = p_academy_id and u.artwork is not null), '[]'::jsonb)
  ) into result;
  return result;
end $$;

revoke all on function public.list_my_curriculum_artwork(uuid, text) from public, anon;
grant execute on function public.list_my_curriculum_artwork(uuid, text) to authenticated;

commit;
