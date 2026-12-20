-- Student lesson artwork: each curriculum lesson carries its artwork candidates, the lesson's own first, then
-- its ancestor sections nearest first. The browser shows the first artwork it knows, matching staff cards
-- (an unknown artwork counts as none). Artwork is decorative and is projected for every row the caller can
-- already see, including upcoming first publications. No table, policy or data changes.
begin;

create function edra_private.curriculum_lesson_artworks(p_academy_id uuid, p_lesson_id uuid, p_path jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('artwork', x.artwork, 'color', x.color) order by x.rank), '[]'::jsonb) from (
    select 0 as rank, l.artwork, l.artwork_color as color from public.content_lessons l
    where l.id = p_lesson_id and l.academy_id = p_academy_id and l.artwork is not null
    union all
    select 100000 - e.i, s.artwork, s.artwork_color from jsonb_array_elements(coalesce(p_path, '[]'::jsonb)) with ordinality e(node, i)
    join public.content_curriculum_sections s on s.id = (e.node ->> 'id')::uuid and s.academy_id = p_academy_id
    where s.artwork is not null
  ) x
$$;
revoke all on function edra_private.curriculum_lesson_artworks(uuid, uuid, jsonb) from public, anon, authenticated;

create or replace function public.list_my_lesson_curriculum(p_academy_id uuid, p_scope text default 'mine', p_search text default '',
  p_offset integer default 0, p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare year_id uuid; record_id uuid; needle text := lower(btrim(coalesce(p_search, ''))); result jsonb;
begin
  if edra_auth.session_allowed() is not true or auth.uid() is null then raise exception 'student_unavailable'; end if;
  if p_scope is null or p_scope not in ('mine', 'all') or char_length(coalesce(p_search, '')) > 100
    or p_offset is null or p_offset not between 0 and 100000 or p_limit is null or p_limit not between 1 and 200 then raise exception 'validation'; end if;
  select id into year_id from public.academic_years where academy_id = p_academy_id and closed_at is null;
  record_id := edra_private.student_caller_record(p_academy_id, year_id);
  if record_id is null then raise exception 'student_unavailable'; end if;
  with visible as (
    select * from edra_private.my_curriculum_rows(p_academy_id, record_id, p_scope = 'all')
  ), blockers as (
    -- One ordered-section pass per program instead of a tree walk per row.
    select b.* from (select distinct l.program_id from public.content_lessons l join visible v on v.lesson_id = l.id and v.published) g
    cross join lateral edra_private.lesson_order_blockers(p_academy_id, g.program_id, record_id) b
  ), activity as (
    select p.lesson_id, max(p.updated_at) as active_at from edra_private.content_video_progress p
    where p.annual_record_id = record_id and p.lesson_id in (select lesson_id from visible) group by p.lesson_id
  ), matched as (
    select v.* from visible v
    where needle = '' or position(needle in lower(v.title)) > 0
      or exists (select 1 from jsonb_array_elements(v.path) s where position(needle in lower(s ->> 'name')) > 0)
  ), page as (
    select m.* from matched m order by m.sort_key limit p_limit offset p_offset
  ), resume as (
    -- The most recently active lesson the student can play and has not finished.
    select v.lesson_id, v.path, a.active_at from visible v join activity a on a.lesson_id = v.lesson_id
    cross join lateral (select edra_private.content_lesson_progress(v.lesson_id, record_id, v.document) as progress) g
    where v.access ->> 'status' = 'active' and not exists (select 1 from blockers b where b.lesson_id = v.lesson_id)
      and coalesce((g.progress ->> 'completed')::integer, 0) < coalesce((g.progress ->> 'total')::integer, 0)
    order by a.active_at desc, v.sort_key limit 1
  ), spotlight as (
    -- Show all: the next upcoming lesson, otherwise the newest publication of the last seven days.
    select x.lesson_id, x.path, x.tier, x.ranked_at from (
      select v.lesson_id, v.path, 0 as tier, (v.upcoming ->> 'scheduledFor')::timestamptz as ranked_at from visible v where v.upcoming is not null
      union all
      select v.lesson_id, v.path, 1, v.published_at from visible v
      where v.published and v.published_at >= clock_timestamp() - interval '7 days'
    ) x where p_scope = 'all'
    order by x.tier, case when x.tier = 0 then extract(epoch from x.ranked_at) else -extract(epoch from x.ranked_at) end limit 1
  )
  select jsonb_build_object(
    'lessons', coalesce((select jsonb_agg(case when p.published then jsonb_build_object(
        'id', p.lesson_id, 'title', p.title, 'path', p.path, 'publishedAt', p.published_at, 'access', p.access,
        'progress', edra_private.content_lesson_progress(p.lesson_id, record_id, p.document),
        'blocker', (select jsonb_build_object('lessonId', b.blocker_id, 'title', b.blocker_title) from blockers b where b.lesson_id = p.lesson_id),
        'type', (select jsonb_build_object('id', t.id, 'name', t.name) from public.content_types t where t.id::text = p.document ->> 'typeId' and t.academy_id = p_academy_id),
        'artworks', edra_private.curriculum_lesson_artworks(p_academy_id, p.lesson_id, p.path),
        'upcoming', null)
      else jsonb_build_object('id', p.lesson_id, 'title', p.title, 'path', p.path,
        'artworks', edra_private.curriculum_lesson_artworks(p_academy_id, p.lesson_id, p.path),
        'upcoming', jsonb_build_object('scheduledFor', p.upcoming -> 'scheduledFor')) end order by p.sort_key) from page p), '[]'::jsonb),
    'total', (select count(*) from matched),
    'hasMore', (select count(*) from matched) > p_offset + p_limit,
    -- `expand` holds the lesson's ancestors only when it is on this page; callers rank resume by `at` and
    -- spotlight by (upcoming, at) across academies.
    'resume', (select jsonb_build_object('id', r.lesson_id, 'at', r.active_at,
        'expand', case when exists (select 1 from page p where p.lesson_id = r.lesson_id) then (select coalesce(jsonb_agg(s -> 'id'), '[]'::jsonb) from jsonb_array_elements(r.path) s) else '[]'::jsonb end)
      from resume r),
    'spotlight', (select jsonb_build_object('upcoming', x.tier = 0, 'at', x.ranked_at,
        'expand', case when exists (select 1 from page p where p.lesson_id = x.lesson_id) then (select coalesce(jsonb_agg(s -> 'id'), '[]'::jsonb) from jsonb_array_elements(x.path) s) else '[]'::jsonb end)
      from spotlight x)
  ) into result;
  return result;
end $$;

revoke all on function public.list_my_lesson_curriculum(uuid, text, text, integer, integer) from public, anon;
grant execute on function public.list_my_lesson_curriculum(uuid, text, text, integer, integer) to authenticated;

commit;
