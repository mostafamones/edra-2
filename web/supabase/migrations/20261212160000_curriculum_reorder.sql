-- Apply all affected sibling positions in one statement. Publication may already have
-- switched deferrable constraints to immediate within this transaction.
begin;

create or replace function edra_private.curriculum_relocate(p_program uuid, p_item uuid, p_parent uuid, p_position integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  moving public.content_curriculum_placements;
  target integer;
begin
  select * into strict moving from public.content_curriculum_placements
    where program_id = p_program and coalesce(lesson_id, section_id) = p_item;
  target := edra_private.curriculum_index(p_program, p_parent, p_item, p_position);
  with siblings as (
    select c.lesson_id, c.section_id, coalesce(c.lesson_id, c.section_id) = p_item as is_moving,
      c.parent_section_id is not distinct from p_parent as in_destination,
      c.position - case when c.parent_section_id is not distinct from moving.parent_section_id
        and c.position > moving.position then 1 else 0 end as after_removal
    from public.content_curriculum_placements c
    where c.program_id = p_program and (c.parent_section_id is not distinct from moving.parent_section_id
      or c.parent_section_id is not distinct from p_parent)
  ), placed as (
    select s.*, case when is_moving then target
      when in_destination and after_removal >= target then after_removal + 1
      else after_removal end as final_position
    from siblings s
  )
  update public.content_curriculum_placements c set position = p.final_position,
    parent_section_id = case when p.is_moving then p_parent else c.parent_section_id end
  from placed p where (c.lesson_id = p.lesson_id or c.section_id = p.section_id)
    and (p.is_moving or c.position <> p.final_position);
end $$;

commit;
