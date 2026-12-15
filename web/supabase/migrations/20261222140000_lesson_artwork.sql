-- Lesson artwork (owner decision, 2026-12-15): a lesson follows the artwork of its nearest ancestor section
-- that has one, unless it has its own. Only the lesson's own choice is stored here; inheritance is resolved
-- from the curriculum tree when shown. Like the planned publication date, it is a curriculum presentation
-- attribute outside the lesson document: it is not versioned, needs no review and leaves published history alone.
begin;

alter table public.content_lessons
  add column artwork text constraint content_lessons_artwork_format check (artwork ~ '^[a-z]+/[a-z0-9-]+$'),
  add column artwork_color text constraint content_lessons_artwork_color_format check (artwork_color ~ '^#[0-9a-f]{6}$'),
  add constraint content_lessons_artwork_color_check check (artwork_color is null or artwork is not null);

-- Sets the lesson's own artwork and color, or clears both so it follows its sections again. Lesson editing
-- rights apply (managers any lesson, instructors their own), in an open year and not while archived.
create function public.set_content_lesson_artwork(p_academy_id uuid, p_lesson_id uuid, p_artwork text, p_color text) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.content_lessons;
begin
  perform edra_private.offering_gate();
  if (p_artwork is not null and p_artwork !~ '^[a-z]+/[a-z0-9-]+$') or (p_color is not null and (p_artwork is null or p_color !~ '^#[0-9a-f]{6}$')) then
    raise exception 'validation';
  end if;
  u := edra_private.content_edit(p_academy_id, p_lesson_id);
  update public.content_lessons set artwork = p_artwork, artwork_color = p_color where id = u.id;
end $$;

revoke all on function public.set_content_lesson_artwork(uuid, uuid, text, text) from public, anon;
grant execute on function public.set_content_lesson_artwork(uuid, uuid, text, text) to authenticated;

commit;
