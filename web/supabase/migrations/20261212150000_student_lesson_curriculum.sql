-- Student lesson curriculum: a trusted, read-only view of the caller's lessons in curriculum order.
--
-- * edra_private.my_curriculum_rows(academy, record, all) is the single eligibility source: the caller's
--   own non-suspended record in the open, started year (student_caller_record), programs of that year for
--   the record's grade that are grade-wide or match its track, then curriculum preorder per program
--   (grade-wide program first). My lessons keeps published lessons with active or expired unrevoked access
--   from any source; Show all adds every eligible published lesson and live upcoming first publications
--   (edra_private.upcoming_lesson, owned by the publication stream). Archived lessons never appear.
-- * public.list_my_lesson_curriculum authorizes first, then searches (lesson title or ancestor section
--   name), counts and pages. Only ancestors of returned lessons are projected (id, name, path). Upcoming
--   rows carry title, path and scheduledFor only; published rows carry the published type. `resume` is the
--   most recently watched active, unblocked, unfinished lesson with its activity time; in Show all
--   `spotlight` is the next upcoming lesson or else the newest publication within seven days. Each carries
--   its ancestor ids in `expand` only when the lesson is on the returned page. Blockers come from one
--   ordered-section pass per program (edra_private.lesson_order_blockers).
-- * The retired Field-era student list, public.list_my_content_lessons, and its private predecessors are
--   dropped; no application reads them.
-- * public.get_my_lesson_place returns the path, the next visible published lesson in authored order and
--   the required-order blocker (edra_private.lesson_order_blocker, owned by the playback stream) for one
--   published lesson the caller can see; anything else is not_found.
-- No table, policy or data changes.
begin;

drop function public.list_my_content_lessons(uuid, integer, integer, text, text, uuid[], boolean);
drop function if exists public.list_my_content_lessons_before_contents(uuid, integer, integer, text);
drop function if exists public.list_my_content_lessons_before_progress(uuid, integer, integer, text);

create function edra_private.my_curriculum_rows(p_academy_id uuid, p_record uuid, p_all boolean)
returns table(lesson_id uuid, sort_key integer[], path jsonb, title text, published boolean, published_at timestamptz,
  document jsonb, access jsonb, upcoming jsonb)
language sql stable security definer set search_path = '' as $$
  with recursive rec as (
    select r.level_id, r.track_id, r.academic_year_id from public.annual_student_records r where r.id = p_record
  ), programs as (
    select p.id, row_number() over (order by p.track_id nulls first, p.id)::integer as rank_no
    from public.content_programs p, rec
    where p.academy_id = p_academy_id and p.academic_year_id = rec.academic_year_id and p.level_id = rec.level_id
      and (p.track_id is null or p.track_id = rec.track_id)
  ), tree as (
    select c.lesson_id, c.section_id, array[g.rank_no, c.position] as sort_key, '[]'::jsonb as path
    from public.content_curriculum_placements c join programs g on g.id = c.program_id
    where c.academy_id = p_academy_id and c.parent_section_id is null
    union all
    select c.lesson_id, c.section_id, t.sort_key || c.position,
      t.path || jsonb_build_array(jsonb_build_object('id', s.id, 'name', s.name))
    from tree t
    join public.content_curriculum_sections s on s.id = t.section_id
    join public.content_curriculum_placements c on c.parent_section_id = t.section_id and c.academy_id = p_academy_id
  ), lessons as (
    select t.lesson_id, t.sort_key, t.path, u.state, v.document, v.published_at,
      case when u.state = 'published' then edra_private.learning_state(p_record, u.id) end as access,
      case when p_all and u.state in ('draft', 'review') then edra_private.upcoming_lesson(p_academy_id, u.id) end as upcoming
    from tree t
    join public.content_lessons u on u.id = t.lesson_id and u.academy_id = p_academy_id
    left join public.content_revisions v on v.lesson_id = u.id and v.revision = u.published_revision and u.state = 'published'
    where t.lesson_id is not null
  )
  select l.lesson_id, l.sort_key, l.path, coalesce(l.document ->> 'title', l.upcoming ->> 'title'), l.state = 'published',
    l.published_at, l.document, l.access, l.upcoming
  from lessons l
  where (l.state = 'published' and l.document is not null and (p_all or l.access ->> 'status' in ('active', 'expired')))
    or l.upcoming is not null
$$;

create function public.list_my_lesson_curriculum(p_academy_id uuid, p_scope text default 'mine', p_search text default '',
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
        'upcoming', null)
      else jsonb_build_object('id', p.lesson_id, 'title', p.title, 'path', p.path,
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

create function public.get_my_lesson_place(p_academy_id uuid, p_lesson_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare year_id uuid; record_id uuid; result jsonb;
begin
  if edra_auth.session_allowed() is not true or auth.uid() is null then raise exception 'student_unavailable'; end if;
  if p_lesson_id is null then raise exception 'validation'; end if;
  select id into year_id from public.academic_years where academy_id = p_academy_id and closed_at is null;
  record_id := edra_private.student_caller_record(p_academy_id, year_id);
  if record_id is null then raise exception 'student_unavailable'; end if;
  with visible as (
    select * from edra_private.my_curriculum_rows(p_academy_id, record_id, true) where published
  ), here as (select * from visible where lesson_id = p_lesson_id)
  select jsonb_build_object(
    'path', h.path,
    'next', (select jsonb_build_object('id', n.lesson_id, 'title', n.title) from visible n where n.sort_key > h.sort_key order by n.sort_key limit 1),
    'blocker', edra_private.lesson_order_blocker(p_academy_id, p_lesson_id, record_id)
  ) into result from here h;
  if result is null then raise exception 'not_found'; end if;
  return result;
end $$;

revoke all on function edra_private.my_curriculum_rows(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.list_my_lesson_curriculum(uuid, text, text, integer, integer) from public, anon;
grant execute on function public.list_my_lesson_curriculum(uuid, text, text, integer, integer) to authenticated;
revoke all on function public.get_my_lesson_place(uuid, uuid) from public, anon;
grant execute on function public.get_my_lesson_place(uuid, uuid) to authenticated;

commit;
