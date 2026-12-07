-- Lesson curriculum: each program owns one ordered tree of sections and lessons.
--
-- * content_curriculum_sections are named containers in one program. content_curriculum_placements gives
--   every lesson and every section exactly one place: its parent section (null = program root) and a dense
--   0-based position among that parent's children, sections and lessons interleaved. Composite keys keep
--   lesson, section and parent in the same academy and program; a trigger rejects cycles immediately.
-- * content_programs.curriculum_revision grows by one with every committed placement change. Staff commands
--   name the program and the revision they saw; a stale revision fails with curriculum_conflict.
-- * Every new lesson, from any command (create, copy, or create_curriculum_lesson), is placed at the end of
--   its program root by a trigger, so a lesson can never exist unplaced.
-- * require_lesson_order (sections) and optional_review (lesson placements) are manager-only settings read by
--   playback authorization. content_lessons.planned_publication_date is private draft planning: only editors
--   of a never-published lesson set it, it never schedules anything, and first publication clears it.
-- * Removing a track moves the track program's whole tree, with its lesson identities, into a new section at
--   the end of the grade-wide program's root, even when a section with the same name exists. The emptied
--   track program keeps its row and original track name as history. Question bank questions keep the
--   program they were saved for.
-- * Earlier track removals left extra grade-wide programs; in the open year each joins the grade curriculum
--   the same way. Lesson versions and timestamps are not changed by that migration, and closed years keep
--   their programs and lessons exactly as they were (only placements are added).
-- * Lesson Fields retire: each program's lessons are placed under one top-level section per legacy Field,
--   read from the working draft: `fieldId`, otherwise the older `fields` map's first selection by field
--   name (the section is that option). Section ids derive from program and field/option; uncategorized
--   lessons stay at the root. The Field commands and the draft validator are removed; drafts drop
--   fieldId/fields on their next write, and stored drafts, draft history, content_fields rows, saved
--   versions, candidates and published snapshots keep their values as historical evidence.
begin;

-- Storage -----------------------------------------------------------------------------------------------
alter table public.content_programs add column curriculum_revision integer not null default 0 check (curriculum_revision >= 0);
alter table public.content_lessons add column planned_publication_date date;
alter table public.content_lessons add constraint content_lessons_program_key unique (academy_id, program_id, id);

create table public.content_curriculum_sections (
  id uuid primary key,
  academy_id uuid not null,
  program_id uuid not null,
  name text not null constraint content_curriculum_sections_name_check
    check (name = btrim(name) and char_length(name) between 1 and 200 and name !~ '[[:cntrl:]]'),
  require_lesson_order boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint content_curriculum_sections_program_fkey foreign key (academy_id, program_id)
    references public.content_programs (academy_id, id) on delete cascade,
  constraint content_curriculum_sections_program_key unique (academy_id, program_id, id)
);

create table public.content_curriculum_placements (
  academy_id uuid not null,
  program_id uuid not null,
  lesson_id uuid constraint content_curriculum_placements_lesson_key unique,
  section_id uuid constraint content_curriculum_placements_section_key unique,
  parent_section_id uuid,
  position integer not null check (position >= 0),
  optional_review boolean not null default false,
  constraint content_curriculum_placements_item_check check (num_nonnulls(lesson_id, section_id) = 1),
  constraint content_curriculum_placements_review_check check (not optional_review or lesson_id is not null),
  constraint content_curriculum_placements_program_fkey foreign key (academy_id, program_id)
    references public.content_programs (academy_id, id) on delete cascade,
  -- Deferrable only so a track merge can move lessons, sections and placements together.
  constraint content_curriculum_placements_lesson_fkey foreign key (academy_id, program_id, lesson_id)
    references public.content_lessons (academy_id, program_id, id) on delete cascade deferrable,
  constraint content_curriculum_placements_section_fkey foreign key (academy_id, program_id, section_id)
    references public.content_curriculum_sections (academy_id, program_id, id) on delete cascade deferrable,
  constraint content_curriculum_placements_parent_fkey foreign key (academy_id, program_id, parent_section_id)
    references public.content_curriculum_sections (academy_id, program_id, id) deferrable,
  -- Commands shift siblings in several statements; density is re-established before each command returns.
  constraint content_curriculum_placements_position_key unique nulls not distinct (program_id, parent_section_id, position)
    deferrable initially deferred
);
create index content_curriculum_sections_academy_idx on public.content_curriculum_sections (academy_id);
create index content_curriculum_placements_academy_idx on public.content_curriculum_placements (academy_id);
create index content_curriculum_placements_parent_idx on public.content_curriculum_placements (academy_id, program_id, parent_section_id);

alter table public.content_curriculum_sections enable row level security;
alter table public.content_curriculum_placements enable row level security;
revoke all on public.content_curriculum_sections, public.content_curriculum_placements from public, anon, authenticated;
grant select on public.content_curriculum_sections, public.content_curriculum_placements to authenticated;
create policy content_curriculum_sections_staff on public.content_curriculum_sections for select to authenticated using (public.is_academy_member(academy_id));
create policy content_curriculum_placements_staff on public.content_curriculum_placements for select to authenticated using (public.is_academy_member(academy_id));
create trigger offering_gate_before_write before insert or update or delete on public.content_curriculum_sections
  for each statement execute function edra_private.offering_statement_gate();
create trigger offering_gate_before_write before insert or update or delete on public.content_curriculum_placements
  for each statement execute function edra_private.offering_statement_gate();

-- Tree helpers -------------------------------------------------------------------------------------------
-- True when p_node is p_ancestor or lies below it.
create function edra_private.curriculum_within(p_node uuid, p_ancestor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with recursive up(id, depth) as (
    select p_node, 0
    union all
    select c.parent_section_id, up.depth + 1 from up join public.content_curriculum_placements c on c.section_id = up.id
    where c.parent_section_id is not null and up.depth < 10000
  )
  select exists(select 1 from up where id = p_ancestor)
$$;

create function edra_private.curriculum_placement_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.section_id is not null and new.parent_section_id is not null and edra_private.curriculum_within(new.parent_section_id, new.section_id) then
    raise exception 'curriculum_cycle';
  end if;
  return null;
end $$;
create trigger content_curriculum_placements_cycle after insert or update of parent_section_id, section_id on public.content_curriculum_placements
  for each row execute function edra_private.curriculum_placement_check();

create function edra_private.curriculum_bump(p_program uuid) returns integer
language sql security definer set search_path = '' as $$
  update public.content_programs set curriculum_revision = curriculum_revision + 1 where id = p_program returning curriculum_revision
$$;

-- Locks a program for a curriculum command after the offering barrier, like every other domain write.
create function edra_private.curriculum_program(p_academy uuid, p_program uuid, p_write boolean) returns public.content_programs
language plpgsql security definer set search_path = '' as $$
declare p public.content_programs;
begin
  if p_write then perform edra_private.offering_gate(); end if;
  perform edra_private.content_actor(p_academy);
  if p_write then select * into p from public.content_programs where id = p_program and academy_id = p_academy for update;
  else select * into p from public.content_programs where id = p_program and academy_id = p_academy;
  end if;
  if not found then raise exception 'not_found'; end if;
  if p_write then
    perform 1 from public.academic_years where id = p.academic_year_id and academy_id = p_academy and closed_at is null for share;
    if not found then raise exception 'year_closed'; end if;
  end if;
  return p;
end $$;

-- The destination parent must be a section of this program; null is the root.
create function edra_private.curriculum_parent(p_program uuid, p_parent uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_parent is not null and not exists(select 1 from public.content_curriculum_sections where id = p_parent and program_id = p_program) then
    raise exception 'not_found';
  end if;
end $$;

-- Checks the 0-based insertion index among p_parent's children other than p_item; null appends.
create function edra_private.curriculum_index(p_program uuid, p_parent uuid, p_item uuid, p_position integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  select count(*) into n from public.content_curriculum_placements
    where program_id = p_program and parent_section_id is not distinct from p_parent and coalesce(lesson_id, section_id) is distinct from p_item;
  if p_position is null then return n; end if;
  if p_position < 0 or p_position > n then raise exception 'validation'; end if;
  return p_position;
end $$;

-- Moves an existing placement to (p_parent, p_position), keeping both sibling lists dense.
create function edra_private.curriculum_relocate(p_program uuid, p_item uuid, p_parent uuid, p_position integer) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.content_curriculum_placements; target integer;
begin
  select * into strict c from public.content_curriculum_placements where program_id = p_program and coalesce(lesson_id, section_id) = p_item;
  target := edra_private.curriculum_index(p_program, p_parent, p_item, p_position);
  update public.content_curriculum_placements set position = position - 1
    where program_id = p_program and parent_section_id is not distinct from c.parent_section_id and position > c.position;
  update public.content_curriculum_placements set position = position + 1
    where program_id = p_program and parent_section_id is not distinct from p_parent and position >= target and coalesce(lesson_id, section_id) <> p_item;
  update public.content_curriculum_placements set parent_section_id = p_parent, position = target
    where program_id = p_program and coalesce(lesson_id, section_id) = p_item;
end $$;

-- Staff read -------------------------------------------------------------------------------------------
-- The whole staff tree in preorder. Any active staff member reads it, including closed years.
create function public.get_content_curriculum(p_academy_id uuid, p_program_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.content_programs := edra_private.curriculum_program(p_academy_id, p_program_id, false);
begin
  return jsonb_build_object('programId', p.id, 'revision', p.curriculum_revision, 'items', coalesce((
    with recursive tree as (
      select c.lesson_id, c.section_id, c.parent_section_id, c.position, c.optional_review, array[c.position] as path
        from public.content_curriculum_placements c where c.program_id = p.id and c.parent_section_id is null
      union all
      select c.lesson_id, c.section_id, c.parent_section_id, c.position, c.optional_review, t.path || c.position
        from public.content_curriculum_placements c join tree t on c.parent_section_id = t.section_id where c.program_id = p.id
    )
    select jsonb_agg(case when t.section_id is not null
      then jsonb_build_object('kind', 'section', 'id', s.id, 'parentId', t.parent_section_id, 'position', t.position,
        'name', s.name, 'requireLessonOrder', s.require_lesson_order, 'createdBy', s.created_by)
      else jsonb_build_object('kind', 'lesson', 'id', l.id, 'parentId', t.parent_section_id, 'position', t.position,
        'title', l.draft ->> 'title', 'state', l.state, 'inReview', l.review_requested_at is not null, 'optionalReview', t.optional_review,
        'plannedPublicationDate', l.planned_publication_date, 'createdBy', l.created_by) end order by t.path)
    from tree t
    left join public.content_curriculum_sections s on s.id = t.section_id
    left join public.content_lessons l on l.id = t.lesson_id), '[]'::jsonb));
end $$;

-- Staff commands -------------------------------------------------------------------------------------------
create function public.create_curriculum_section(p_academy_id uuid, p_program_id uuid, p_expected_revision integer,
  p_section_id uuid, p_name text, p_parent_id uuid, p_position integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.content_programs := edra_private.curriculum_program(p_academy_id, p_program_id, true); n text := btrim(coalesce(p_name, '')); target integer;
begin
  if p_section_id is null then raise exception 'validation'; end if;
  if exists(select 1 from public.content_curriculum_sections where id = p_section_id and program_id = p.id and created_by = auth.uid()) then
    return jsonb_build_object('revision', p.curriculum_revision);
  end if;
  if p_expected_revision is distinct from p.curriculum_revision then raise exception 'curriculum_conflict'; end if;
  if char_length(n) not between 1 and 200 or n ~ '[[:cntrl:]]' then raise exception 'validation'; end if;
  perform edra_private.curriculum_parent(p.id, p_parent_id);
  target := edra_private.curriculum_index(p.id, p_parent_id, p_section_id, p_position);
  if exists(select 1 from public.content_curriculum_sections where id = p_section_id) then raise exception 'validation'; end if;
  insert into public.content_curriculum_sections (id, academy_id, program_id, name, created_by) values (p_section_id, p_academy_id, p.id, n, auth.uid());
  update public.content_curriculum_placements set position = position + 1
    where program_id = p.id and parent_section_id is not distinct from p_parent_id and position >= target;
  insert into public.content_curriculum_placements (academy_id, program_id, section_id, parent_section_id, position)
    values (p_academy_id, p.id, p_section_id, p_parent_id, target);
  return jsonb_build_object('revision', edra_private.curriculum_bump(p.id));
end $$;

-- Creates a draft lesson at a location. The lesson insert places it at the root end and bumps the revision
-- once; it is then moved without a second bump.
create function public.create_curriculum_lesson(p_academy_id uuid, p_program_id uuid, p_expected_revision integer,
  p_lesson_id uuid, p_title text, p_parent_id uuid, p_position integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.content_programs := edra_private.curriculum_program(p_academy_id, p_program_id, true); title text := btrim(coalesce(p_title, ''));
begin
  if p_lesson_id is null then raise exception 'validation'; end if;
  if exists(select 1 from public.content_lessons where id = p_lesson_id and program_id = p.id and created_by = auth.uid()) then
    return jsonb_build_object('revision', p.curriculum_revision);
  end if;
  if p_expected_revision is distinct from p.curriculum_revision then raise exception 'curriculum_conflict'; end if;
  if char_length(title) not between 1 and 200 then raise exception 'validation'; end if;
  perform edra_private.curriculum_parent(p.id, p_parent_id);
  perform edra_private.curriculum_index(p.id, p_parent_id, p_lesson_id, p_position);
  if exists(select 1 from public.content_lessons where id = p_lesson_id) then raise exception 'validation'; end if;
  insert into public.content_lessons (id, academy_id, program_id, created_by, draft)
    values (p_lesson_id, p_academy_id, p.id, auth.uid(), jsonb_build_object('title', title, 'description', '', 'items', '[]'::jsonb));
  perform edra_private.curriculum_relocate(p.id, p_lesson_id, p_parent_id, p_position);
  return jsonb_build_object('revision', (select curriculum_revision from public.content_programs where id = p.id));
end $$;

-- Lessons follow lesson editing: managers move any lesson; instructors move their own unarchived lessons.
-- Sections: managers, or the instructor who created one whose lessons are all their own.
create function public.move_curriculum_item(p_academy_id uuid, p_program_id uuid, p_expected_revision integer,
  p_item_kind text, p_item_id uuid, p_parent_id uuid, p_position integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.content_programs := edra_private.curriculum_program(p_academy_id, p_program_id, true);
  manager boolean := public.academy_role_for(p_academy_id) in ('owner', 'head_admin', 'admin'); allowed boolean;
begin
  if p_item_kind is null or p_item_kind not in ('lesson', 'section') or p_item_id is null then raise exception 'validation'; end if;
  if p_expected_revision is distinct from p.curriculum_revision then raise exception 'curriculum_conflict'; end if;
  if p_item_kind = 'lesson' then
    select manager or (l.created_by = auth.uid() and l.state <> 'archived') into allowed
      from public.content_curriculum_placements c join public.content_lessons l on l.id = c.lesson_id
      where c.program_id = p.id and c.lesson_id = p_item_id;
  else
    select manager or (s.created_by = auth.uid() and not exists(
        select 1 from public.content_curriculum_placements d join public.content_lessons l on l.id = d.lesson_id
        where d.program_id = p.id and d.parent_section_id is not null and edra_private.curriculum_within(d.parent_section_id, s.id)
          and (l.created_by <> auth.uid() or l.state = 'archived'))) into allowed
      from public.content_curriculum_placements c join public.content_curriculum_sections s on s.id = c.section_id
      where c.program_id = p.id and c.section_id = p_item_id;
  end if;
  if not found then raise exception 'not_found'; end if;
  if not allowed then raise exception 'forbidden'; end if;
  perform edra_private.curriculum_parent(p.id, p_parent_id);
  if p_item_kind = 'section' and p_parent_id is not null and edra_private.curriculum_within(p_parent_id, p_item_id) then
    raise exception 'curriculum_cycle';
  end if;
  perform edra_private.curriculum_relocate(p.id, p_item_id, p_parent_id, p_position);
  return jsonb_build_object('revision', edra_private.curriculum_bump(p.id));
end $$;

-- Renames a section (managers or its creator) or changes Require lesson order (managers). Null keeps a value.
create function public.update_curriculum_section(p_academy_id uuid, p_program_id uuid, p_expected_revision integer,
  p_section_id uuid, p_name text, p_require_lesson_order boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.content_programs := edra_private.curriculum_program(p_academy_id, p_program_id, true);
  manager boolean := public.academy_role_for(p_academy_id) in ('owner', 'head_admin', 'admin'); s public.content_curriculum_sections; n text;
begin
  if p_expected_revision is distinct from p.curriculum_revision then raise exception 'curriculum_conflict'; end if;
  select * into s from public.content_curriculum_sections where id = p_section_id and program_id = p.id for update;
  if not found then raise exception 'not_found'; end if;
  if p_name is not null then
    n := btrim(p_name);
    if char_length(n) not between 1 and 200 or n ~ '[[:cntrl:]]' then raise exception 'validation'; end if;
    if not manager and s.created_by is distinct from auth.uid() then raise exception 'forbidden'; end if;
  end if;
  if p_require_lesson_order is not null and p_require_lesson_order <> s.require_lesson_order and not manager then raise exception 'forbidden'; end if;
  update public.content_curriculum_sections set name = coalesce(n, name), require_lesson_order = coalesce(p_require_lesson_order, require_lesson_order)
    where id = s.id;
  return jsonb_build_object('revision', edra_private.curriculum_bump(p.id));
end $$;

-- Marks a lesson as an optional review that Require lesson order skips. Managers only.
create function public.set_curriculum_optional_review(p_academy_id uuid, p_program_id uuid, p_expected_revision integer,
  p_lesson_id uuid, p_optional boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.content_programs := edra_private.curriculum_program(p_academy_id, p_program_id, true);
begin
  if p_optional is null then raise exception 'validation'; end if;
  if public.academy_role_for(p_academy_id) not in ('owner', 'head_admin', 'admin') then raise exception 'forbidden'; end if;
  if p_expected_revision is distinct from p.curriculum_revision then raise exception 'curriculum_conflict'; end if;
  update public.content_curriculum_placements set optional_review = p_optional where program_id = p.id and lesson_id = p_lesson_id;
  if not found then raise exception 'not_found'; end if;
  return jsonb_build_object('revision', edra_private.curriculum_bump(p.id));
end $$;

-- The program for a year, grade and optional track, created on first use like create_content_lesson does,
-- so a section can be added before the program has any lesson.
create function public.open_content_program(p_academy_id uuid, p_year_id uuid, p_level_id text, p_track_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare program public.content_programs;
begin
  perform edra_private.offering_gate();
  perform edra_private.content_actor(p_academy_id);
  perform 1 from public.academic_years where id = p_year_id and academy_id = p_academy_id and closed_at is null for share;
  if not found then raise exception 'year_closed'; end if;
  if p_level_id is null then raise exception 'validation'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_academy_id||':'||p_year_id||':'||p_level_id||':'||coalesce(p_track_id::text,''),0));
  select * into program from public.content_programs where academy_id = p_academy_id and academic_year_id = p_year_id and level_id = p_level_id
    and track_id is not distinct from p_track_id order by (original_track_name is not null), id limit 1;
  if not found then
    insert into public.content_programs (academy_id, academic_year_id, level_id, track_id) values (p_academy_id, p_year_id, p_level_id, p_track_id) returning * into program;
  end if;
  return jsonb_build_object('programId', program.id, 'revision', program.curriculum_revision);
end $$;

-- Private planning date for a never-published lesson. Editing rights as the draft; no version change.
create function public.set_content_lesson_planned_date(p_academy_id uuid, p_lesson_id uuid, p_date date) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.content_lessons;
begin
  perform edra_private.offering_gate();
  u := edra_private.content_edit(p_academy_id, p_lesson_id);
  if u.published_revision > 0 then raise exception 'validation'; end if;
  update public.content_lessons set planned_publication_date = p_date where id = u.id;
end $$;

create function edra_private.content_lesson_planned_clear() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.planned_publication_date := null;
  return new;
end $$;
create trigger content_lessons_planned_clear before update on public.content_lessons for each row
  when (new.published_revision > 0 and new.planned_publication_date is not null) execute function edra_private.content_lesson_planned_clear();

-- Program placement -----------------------------------------------------------------------------------------
-- Every new lesson starts at the end of its program root.
create function edra_private.curriculum_place_lesson() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.content_programs where id = new.program_id for update;
  insert into public.content_curriculum_placements (academy_id, program_id, lesson_id, parent_section_id, position)
    select new.academy_id, new.program_id, new.id, null, count(*)::integer from public.content_curriculum_placements
    where program_id = new.program_id and parent_section_id is null;
  perform edra_private.curriculum_bump(new.program_id);
  return null;
end $$;

-- Moves a program's whole tree, with its lessons, under a new section at the end of p_target's root.
-- Lesson IDs, sections, order, history and question bank programs stay. A live track removal (p_live)
-- gives open editors of moved unarchived lessons a version change, as track removal always has.
create function edra_private.curriculum_merge(p_source uuid, p_target uuid, p_name text, p_live boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.content_programs; section uuid := gen_random_uuid();
begin
  select * into strict s from public.content_programs where id = p_source for update;
  perform 1 from public.content_programs where id = p_target and academy_id = s.academy_id for update;
  if not found or p_source = p_target then raise exception 'validation'; end if;
  if not exists(select 1 from public.content_curriculum_placements where program_id = p_source) then return null; end if;
  set constraints public.content_curriculum_placements_lesson_fkey, public.content_curriculum_placements_section_fkey,
    public.content_curriculum_placements_parent_fkey deferred;
  insert into public.content_curriculum_sections (id, academy_id, program_id, name, created_by)
    values (section, s.academy_id, p_target, left(coalesce(nullif(btrim(p_name), ''), 'Track'), 200), auth.uid());
  insert into public.content_curriculum_placements (academy_id, program_id, section_id, parent_section_id, position)
    select s.academy_id, p_target, section, null, count(*)::integer from public.content_curriculum_placements
    where program_id = p_target and parent_section_id is null;
  update public.content_curriculum_sections set program_id = p_target where program_id = p_source;
  update public.content_curriculum_placements set program_id = p_target, parent_section_id = coalesce(parent_section_id, section)
    where program_id = p_source;
  update public.content_lessons set program_id = p_target where program_id = p_source and not p_live;
  update public.content_lessons set program_id = p_target, updated_at = now(),
    version = version + case when state <> 'archived' then 1 else 0 end where program_id = p_source and p_live;
  update public.content_programs set original_track_name = coalesce(original_track_name, nullif(btrim(p_name), '')) where id = p_source;
  perform edra_private.curriculum_bump(p_source);
  perform edra_private.curriculum_bump(p_target);
  set constraints public.content_curriculum_placements_lesson_fkey, public.content_curriculum_placements_section_fkey,
    public.content_curriculum_placements_parent_fkey immediate;
  return section;
end $$;

-- The grade-wide program a new lesson of (year, level) joins: one without a retired-track history first.
create function edra_private.content_level_program(p_academy uuid, p_year uuid, p_level text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare program uuid;
begin
  select id into program from public.content_programs where academy_id = p_academy and academic_year_id = p_year and level_id = p_level
    and track_id is null order by (original_track_name is not null), id limit 1;
  if program is null then
    insert into public.content_programs (academy_id, academic_year_id, level_id, track_id) values (p_academy, p_year, p_level, null) returning id into program;
  end if;
  return program;
end $$;

-- Called by track removal before the track changes: the open year's track curriculum joins the grade.
create function edra_private.curriculum_retire_track(p_academy uuid, p_level text, p_track uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare y uuid; source record;
begin
  select id into y from public.academic_years where academy_id = p_academy and closed_at is null;
  if y is null then return; end if;
  for source in select p.id from public.content_programs p where p.academy_id = p_academy and p.academic_year_id = y and p.level_id = p_level
    and p.track_id = p_track and exists(select 1 from public.content_curriculum_placements c where c.program_id = p.id) order by p.id
  loop
    perform edra_private.curriculum_merge(source.id, edra_private.content_level_program(p_academy, y, p_level), p_name, true);
  end loop;
end $$;

-- Places every unplaced lesson of a program: one top-level section per legacy Field, in name order, then
-- uncategorized lessons at the root, each list oldest first. The working draft is the classification:
-- its fieldId, otherwise the `fields` map entry with the first field name (field id breaks ties), whose
-- option names the section. Section ids derive from the program and the field or option.
create function edra_private.curriculum_backfill(p_program uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.content_programs; grp record; placed boolean := false;
begin
  select * into strict p from public.content_programs where id = p_program for update;
  create temporary table if not exists curriculum_legacy (lesson_id uuid, section_id uuid, name text, created_by uuid, created_at timestamptz) on commit drop;
  delete from pg_temp.curriculum_legacy;
  insert into pg_temp.curriculum_legacy
    select l.id, md5(p.id::text || ':' || legacy.kind || ':' || legacy.id::text)::uuid, legacy.name, legacy.created_by, l.created_at
    from public.content_lessons l
    left join lateral (
      select * from (
        select 'field' as kind, fld.id, fld.name, fld.created_by, 0 as rank_kind, fld.name as field_name, fld.id as field_id
          from public.content_fields fld where fld.academy_id = l.academy_id and fld.id::text = lower(l.draft ->> 'fieldId')
        union all
        select 'option', opt.id, opt.name, opt.created_by, 1, fld.name, fld.id
          from jsonb_each_text(case when jsonb_typeof(l.draft -> 'fields') = 'object' then l.draft -> 'fields' else '{}'::jsonb end) e
          join public.content_fields fld on fld.academy_id = l.academy_id and fld.id::text = lower(e.key)
          join public.content_field_options opt on opt.academy_id = l.academy_id and opt.field_id = fld.id and opt.id::text = lower(e.value)
      ) choice order by choice.rank_kind, lower(choice.field_name), choice.field_id limit 1
    ) legacy on true
    where l.program_id = p.id and not exists(select 1 from public.content_curriculum_placements c where c.lesson_id = l.id);
  for grp in select x.section_id, min(x.name) as name, (array_agg(x.created_by order by x.lesson_id))[1] as created_by
    from pg_temp.curriculum_legacy x where x.section_id is not null group by x.section_id order by lower(min(x.name)), x.section_id
  loop
    if not exists(select 1 from public.content_curriculum_sections where id = grp.section_id) then
      insert into public.content_curriculum_sections (id, academy_id, program_id, name, created_by) values (grp.section_id, p.academy_id, p.id, grp.name, grp.created_by);
      insert into public.content_curriculum_placements (academy_id, program_id, section_id, parent_section_id, position)
        select p.academy_id, p.id, grp.section_id, null, count(*)::integer from public.content_curriculum_placements where program_id = p.id and parent_section_id is null;
    end if;
    insert into public.content_curriculum_placements (academy_id, program_id, lesson_id, parent_section_id, position)
      select p.academy_id, p.id, x.lesson_id, grp.section_id,
        (select count(*) from public.content_curriculum_placements where program_id = p.id and parent_section_id = grp.section_id)::integer
          + row_number() over (order by x.created_at, x.lesson_id)::integer - 1
      from pg_temp.curriculum_legacy x where x.section_id = grp.section_id;
    placed := true;
  end loop;
  insert into public.content_curriculum_placements (academy_id, program_id, lesson_id, parent_section_id, position)
    select p.academy_id, p.id, x.lesson_id, null,
      (select count(*) from public.content_curriculum_placements where program_id = p.id and parent_section_id is null)::integer
        + row_number() over (order by x.created_at, x.lesson_id)::integer - 1
    from pg_temp.curriculum_legacy x where x.section_id is null;
  if found or placed then perform edra_private.curriculum_bump(p.id); end if;
end $$;

-- Existing data --------------------------------------------------------------------------------------------
-- Placement is not an offering use: stopped levels and closed years are organized too.
alter table public.content_programs disable trigger offering_available_before_use;
alter table public.content_lessons disable trigger offering_available_before_use;
do $$
declare p record; target uuid;
begin
  for p in select id from public.content_programs order by id loop
    perform edra_private.curriculum_backfill(p.id);
  end loop;
  -- Earlier track removals left extra grade-wide programs; in the open year each joins the grade curriculum
  -- as a section. Closed years keep their programs as they were.
  for p in select s.id, s.academy_id, s.academic_year_id, s.level_id, s.original_track_name from public.content_programs s
    join public.academic_years y on y.id = s.academic_year_id and y.closed_at is null
    where s.track_id is null and s.original_track_name is not null order by s.id
  loop
    target := edra_private.content_level_program(p.academy_id, p.academic_year_id, p.level_id);
    if target <> p.id then perform edra_private.curriculum_merge(p.id, target, p.original_track_name, false); end if;
  end loop;
end $$;

alter table public.content_programs enable trigger offering_available_before_use;
alter table public.content_lessons enable trigger offering_available_before_use;

create trigger content_lessons_curriculum_place after insert on public.content_lessons
  for each row execute function edra_private.curriculum_place_lesson();

-- Track removal and lesson creation ------------------------------------------------------------------------
do $$
declare definition text; updated text;
begin
  definition := pg_get_functiondef('edra_private.retire_offering_track(uuid,text,uuid)'::regprocedure);
  updated := regexp_replace(definition, '(if not found then raise exception ''not_found''; end if;)',
    E'\\1\n  perform edra_private.curriculum_retire_track(p_academy,p_level,p_track,original_name);');
  if updated = definition then raise exception 'Track retirement changed'; end if;
  execute updated;
  -- New lessons join the same grade-wide program a track merge chose.
  definition := pg_get_functiondef('public.create_content_lesson(uuid,uuid,text,uuid,uuid,text)'::regprocedure);
  updated := replace(definition, 'track_id is not distinct from p_track_id order by id limit 1',
    'track_id is not distinct from p_track_id order by (original_track_name is not null), id limit 1');
  if updated = definition then raise exception 'Lesson creation changed'; end if;
  execute updated;
  -- A revision-only change to a program is not an offering use, so stopped levels can still be organized.
  definition := pg_get_functiondef('edra_private.guard_offering_use()'::regprocedure);
  updated := replace(definition, 'elsif tg_table_name=''content_programs'' then must_check:=true;',
    'elsif tg_table_name=''content_programs'' then must_check:=tg_op=''INSERT'' or (n-''curriculum_revision'') is distinct from (o-''curriculum_revision'');');
  if updated = definition then raise exception 'Offering guard changed'; end if;
  execute updated;
end $$;

-- Field retirement -----------------------------------------------------------------------------------------
drop function public.save_content_field(uuid, uuid, text);
drop function public.retire_content_field(uuid, uuid, uuid);
drop function public.save_content_field_option(uuid, uuid, uuid, text);
drop trigger if exists content_lesson_fields_check on public.content_lessons;
drop trigger if exists content_lesson_field_check on public.content_lessons;
drop function if exists edra_private.content_lesson_fields();
drop function if exists edra_private.content_lesson_field();

create function edra_private.content_lesson_retired_fields() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.draft := new.draft - 'fieldId' - 'fields';
  return new;
end $$;
create trigger content_lesson_retired_fields before insert or update of draft on public.content_lessons for each row
  when (new.draft ? 'fieldId' or new.draft ? 'fields') execute function edra_private.content_lesson_retired_fields();

-- Grants ---------------------------------------------------------------------------------------------------
revoke all on function public.get_content_curriculum(uuid, uuid),
  public.create_curriculum_section(uuid, uuid, integer, uuid, text, uuid, integer),
  public.create_curriculum_lesson(uuid, uuid, integer, uuid, text, uuid, integer),
  public.move_curriculum_item(uuid, uuid, integer, text, uuid, uuid, integer),
  public.update_curriculum_section(uuid, uuid, integer, uuid, text, boolean),
  public.set_curriculum_optional_review(uuid, uuid, integer, uuid, boolean),
  public.set_content_lesson_planned_date(uuid, uuid, date), public.open_content_program(uuid, uuid, text, uuid) from public, anon;
grant execute on function public.get_content_curriculum(uuid, uuid),
  public.create_curriculum_section(uuid, uuid, integer, uuid, text, uuid, integer),
  public.create_curriculum_lesson(uuid, uuid, integer, uuid, text, uuid, integer),
  public.move_curriculum_item(uuid, uuid, integer, text, uuid, uuid, integer),
  public.update_curriculum_section(uuid, uuid, integer, uuid, text, boolean),
  public.set_curriculum_optional_review(uuid, uuid, integer, uuid, boolean),
  public.set_content_lesson_planned_date(uuid, uuid, date), public.open_content_program(uuid, uuid, text, uuid) to authenticated;
revoke all on function edra_private.curriculum_within(uuid, uuid), edra_private.curriculum_placement_check(), edra_private.curriculum_bump(uuid),
  edra_private.curriculum_program(uuid, uuid, boolean), edra_private.curriculum_parent(uuid, uuid), edra_private.curriculum_index(uuid, uuid, uuid, integer),
  edra_private.curriculum_relocate(uuid, uuid, uuid, integer), edra_private.content_lesson_planned_clear(), edra_private.curriculum_place_lesson(),
  edra_private.curriculum_merge(uuid, uuid, text, boolean), edra_private.content_level_program(uuid, uuid, text),
  edra_private.curriculum_retire_track(uuid, text, uuid, text), edra_private.curriculum_backfill(uuid),
  edra_private.content_lesson_retired_fields() from public, anon, authenticated, service_role;

commit;
