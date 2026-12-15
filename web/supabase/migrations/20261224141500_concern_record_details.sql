-- Search, shared messages and linked records use the same lesson art and assessment audience.
begin;
create or replace function edra_private.concern_record_json(p_academy_id uuid, p_kind text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  item jsonb := edra_private.concern_record(p_academy_id, p_kind, p_id);
  level_name text;
  art text;
  color text;
begin
  if item is null then return jsonb_build_object('kind', p_kind, 'id', p_id, 'label', null); end if;
  if p_kind = 'content_lesson' then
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
    return item || jsonb_strip_nulls(jsonb_build_object('level', level_name, 'artwork', art, 'artworkColor', color));
  elsif p_kind in ('assignment', 'exam') then
    level_name := item->>'info';
    if level_name is null then
      -- Group audiences have no explicit level. Only show a level if every group shares it.
      select min(l.name) into level_name
      from (
        select group_id from public.assignment_audience_groups where p_kind = 'assignment' and academy_id = p_academy_id and assignment_id = p_id
        union all
        select group_id from public.exam_audience_groups where p_kind = 'exam' and academy_id = p_academy_id and exam_id = p_id
      ) a
      left join public.groups g on g.id = a.group_id and g.academy_id = p_academy_id
      left join public.global_levels l on l.id = g.level_id
      having count(distinct l.id) = 1 and count(l.id) = count(*);
    end if;
    if level_name is not null then return item || jsonb_build_object('level', level_name, 'info', level_name); end if;
  end if;
  return item;
end $$;

create or replace function edra_private.concern_strip_record(p_academy_id uuid, p_kind text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  item jsonb := edra_private.concern_record_json(p_academy_id, p_kind, p_id);
  level_name text;
begin
  if item->>'label' is null or p_kind in ('content_lesson', 'assignment', 'exam') then return item; end if;
  case p_kind
  when 'session' then
    select l.name into level_name from public.sessions s join public.global_levels l on l.id = s.level_id
      where s.academy_id = p_academy_id and s.id = p_id;
  when 'schedule' then
    select l.name into level_name from public.schedules s join public.global_levels l on l.id = s.level_id
      where s.academy_id = p_academy_id and s.id = p_id;
  else
    level_name := item->>'info';
  end case;
  return item || jsonb_strip_nulls(jsonb_build_object('level', level_name));
end $$;
commit;
