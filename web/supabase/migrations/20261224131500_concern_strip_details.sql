-- Return only the extra display fields needed for linked records. No per-card sheet requests.
begin;
create function edra_private.concern_strip_record(p_academy_id uuid, p_kind text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  item jsonb := edra_private.concern_record_json(p_academy_id, p_kind, p_id);
  level_name text;
  art text;
  color text;
begin
  if item->>'label' is null then return item; end if;
  case p_kind
  when 'session' then
    select l.name into level_name from public.sessions s join public.global_levels l on l.id = s.level_id
      where s.academy_id = p_academy_id and s.id = p_id;
  when 'schedule' then
    select l.name into level_name from public.schedules s join public.global_levels l on l.id = s.level_id
      where s.academy_id = p_academy_id and s.id = p_id;
  when 'content_lesson' then
    -- Older schemas without the artwork columns fall back to the lesson icon.
    select l.name, to_jsonb(c)->>'artwork', to_jsonb(c)->>'artwork_color' into level_name, art, color
    from public.content_lessons c join public.content_programs p on p.id = c.program_id and p.academy_id = c.academy_id
    join public.global_levels l on l.id = p.level_id where c.academy_id = p_academy_id and c.id = p_id;
    if art is null then
      with recursive ancestors(id, depth) as (
        select p.parent_section_id, 1 from public.content_curriculum_placements p
          where p.academy_id = p_academy_id and p.lesson_id = p_id
        union all
        select p.parent_section_id, a.depth + 1 from ancestors a join public.content_curriculum_placements p
          on p.section_id = a.id and p.academy_id = p_academy_id where a.depth < 64
      )
      select to_jsonb(s)->>'artwork', to_jsonb(s)->>'artwork_color' into art, color
      from ancestors a join public.content_curriculum_sections s on s.id = a.id and s.academy_id = p_academy_id
      where to_jsonb(s)->>'artwork' is not null order by a.depth limit 1;
    end if;
  else
    level_name := item->>'info';
  end case;
  return item || jsonb_strip_nulls(jsonb_build_object('level', level_name, 'artwork', art, 'artworkColor', color));
end $$;
revoke all on function edra_private.concern_strip_record(uuid,text,uuid) from public, anon, authenticated;

create or replace function edra_private.concern_links_json(p_academy_id uuid, p_concern_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(edra_private.concern_strip_record(l.academy_id, l.kind, l.entity_id)
    order by l.created_at, l.kind, l.entity_id), '[]'::jsonb)
  from public.concern_links l join public.concerns c on c.id = l.concern_id
  where l.academy_id = p_academy_id and l.concern_id = p_concern_id and l.kind = any(edra_private.concern_record_kinds())
    and not c.staff_room and c.direct_key is null;
$$;
commit;
