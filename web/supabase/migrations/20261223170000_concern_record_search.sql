-- Keep existing history readable. Only these kinds are valid for new references and picker searches.
begin;
create or replace function edra_private.concern_record_kinds() returns text[]
language sql immutable set search_path = '' as $$
  select array['student','group','session','schedule','assignment','exam','content_lesson']
$$;

-- Retired kinds remain in historical events and messages only.
create or replace function edra_private.concern_links_json(p_academy_id uuid, p_concern_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(edra_private.concern_record_json(l.academy_id, l.kind, l.entity_id)
    order by l.created_at, l.kind, l.entity_id), '[]'::jsonb)
  from public.concern_links l join public.concerns c on c.id = l.concern_id
  where l.academy_id = p_academy_id and l.concern_id = p_concern_id and l.kind = any(edra_private.concern_record_kinds())
    and not c.staff_room and c.direct_key is null;
$$;

create function public.concern_record_search(p_academy_id uuid, p_concern_id uuid, p_query text, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare needle text := lower(btrim(coalesce(p_query, ''))); page jsonb;
begin
  if p_concern_id is null then
    if auth.uid() is null or not public.is_academy_manager(p_academy_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  else
    perform edra_private.require_concern_read(p_academy_id, p_concern_id);
  end if;
  if char_length(needle) > 100 or p_offset is null or p_offset < 0 then perform edra_private.concern_fail('validation'); end if;
  -- Match the same annual record the student sheet opens. Interleave equally relevant kinds so a large
  -- roster doesn't push every other choice off the first page. Resolve only the page the reader sees.
  with students as (
    select distinct on (r.academy_student_profile_id) r.academy_student_profile_id as profile, r.full_name,
      r.archived_at, r.level_id, r.primary_group_id
    from public.annual_student_records r join public.academic_years y on y.id = r.academic_year_id
    where r.academy_id = p_academy_id
    order by r.academy_student_profile_id, y.start_year desc, r.created_at desc, r.id
  ), entities(kind,id,title,context,archived,stamp,group_name,priority) as (
    select 'student'::text, s.profile, s.full_name, concat_ws(' ', l.name, g.name), s.archived_at is not null,
      null::timestamptz, g.name, 1 from students s
      left join public.global_levels l on l.id = s.level_id
      left join public.groups g on g.id = s.primary_group_id and g.academy_id = p_academy_id
    union all select 'group', g.id, g.name, l.name, g.archived_at is not null, null, null, 2
      from public.groups g left join public.global_levels l on l.id = g.level_id where g.academy_id = p_academy_id
    union all select 'session', s.id, s.schedule_title, s.group_name, false, s.started_at, null, 3
      from public.sessions s where s.academy_id = p_academy_id
    union all select 'schedule', s.id, s.title, s.location, s.archived_at is not null, null, null, 4
      from public.schedules s where s.academy_id = p_academy_id
    union all select 'assignment', a.id, a.title, l.name, a.archived_at is not null, a.created_at, null, 5
      from public.assignments a left join public.global_levels l on l.id = a.level_id where a.academy_id = p_academy_id
    union all select 'exam', x.id, x.title, l.name, x.archived_at is not null, x.created_at, null, 6
      from public.exams x left join public.global_levels l on l.id = x.level_id where x.academy_id = p_academy_id
    union all select 'content_lesson', c.id, coalesce(nullif(btrim(c.draft->>'title'), ''), 'Untitled lesson'),
      null, c.state = 'archived', c.updated_at, null, 7 from public.content_lessons c where c.academy_id = p_academy_id
  ), matches as (
    select e.*, case when lower(title) = needle then 0 when starts_with(lower(title), needle) then 1
      when strpos(lower(title),needle) > 0 then 2 else 3 end as relevance
    from entities e where strpos(lower(concat_ws(' ',title,context)),needle) > 0
  ), ranked as (
    select m.*, row_number() over (partition by archived,relevance,kind order by stamp desc nulls last, title, id) as pos from matches m
  ), batch as (
    select * from ranked order by archived,relevance,pos,priority limit 37 offset p_offset
  ), visible as (
    select * from batch order by archived,relevance,pos,priority limit 36
  )
  select jsonb_build_object('items', coalesce(jsonb_agg(
    edra_private.concern_record_json(p_academy_id,kind,id) || jsonb_build_object('groupName',group_name,'archived',archived)
    order by archived,relevance,pos,priority), '[]'::jsonb), 'hasMore', (select count(*) > 36 from batch))
  into page from visible;
  return page;
end $$;
revoke all on function public.concern_record_search(uuid,uuid,text,integer) from public, anon;
grant execute on function public.concern_record_search(uuid,uuid,text,integer) to authenticated;
commit;
