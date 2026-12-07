-- Academy-defined unit fields (such as Subject or Type) for browsing content.
--
-- * content_fields / content_field_options: one academy-wide catalog shared by every program and year.
--   Managers (Owner, Head Admin, Admin) create, rename and retire entries through the commands below;
--   staff read them under RLS; nobody writes the tables directly. Entries are never deleted, so a
--   selection always resolves to a name. Names are trimmed and unique among active entries.
-- * A unit's selections live in its working document as `fields: {"<field id>": "<option id>"}`, so
--   they save, version, schedule and publish with the rest of the unit and every snapshot keeps the
--   values it was published with. Documents without `fields` are unassigned.
-- * content_unit_fields_check validates every draft write at the database boundary: the option belongs
--   to that field in the unit's academy, and a new selection must use active entries. A selection the
--   stored draft already had may stay after retirement, and any selection can be cleared.
-- * Whole-unit copies start without selections.
-- * list_my_content_units gains the student scope (Discover or My courses), field filters and field
--   grouping, applied before pagination, plus the field choices present in the scoped list. Existing
--   callers keep the same arguments and response.
begin;

create table public.content_fields (
  id uuid primary key,
  academy_id uuid not null references public.academies (id) on delete cascade,
  name text not null constraint content_fields_name_check check (name = btrim(name) and char_length(name) between 1 and 60 and name !~ '[[:cntrl:]]'),
  retired_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (academy_id, id)
);
create unique index content_fields_active_name_key on public.content_fields (academy_id, lower(name)) where retired_at is null;

create table public.content_field_options (
  id uuid primary key,
  academy_id uuid not null,
  field_id uuid not null,
  name text not null constraint content_field_options_name_check check (name = btrim(name) and char_length(name) between 1 and 60 and name !~ '[[:cntrl:]]'),
  retired_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (academy_id, field_id) references public.content_fields (academy_id, id) on delete cascade
);
create unique index content_field_options_active_name_key on public.content_field_options (field_id, lower(name)) where retired_at is null;
create index content_field_options_academy_idx on public.content_field_options (academy_id);

alter table public.content_fields enable row level security;
alter table public.content_field_options enable row level security;
revoke all on public.content_fields, public.content_field_options from public, anon, authenticated;
grant select on public.content_fields, public.content_field_options to authenticated;
create policy content_fields_select_staff on public.content_fields for select to authenticated using (public.is_academy_member(academy_id));
create policy content_field_options_select_staff on public.content_field_options for select to authenticated using (public.is_academy_member(academy_id));

create function edra_private.content_field_name(p_name text) returns text
language plpgsql immutable set search_path = '' as $$
declare n text := btrim(coalesce(p_name, ''));
begin
  if char_length(n) not between 1 and 60 or n ~ '[[:cntrl:]]' then raise exception 'validation'; end if;
  return n;
end $$;

-- Creates a field with the caller's id, or renames it; a retry with the same id and name changes nothing.
create function public.save_content_field(p_academy_id uuid, p_field_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare f public.content_fields; n text := edra_private.content_field_name(p_name);
begin
  perform edra_private.content_actor(p_academy_id, true);
  if p_field_id is null then raise exception 'validation'; end if;
  perform pg_advisory_xact_lock(hashtextextended('content-fields:' || p_academy_id::text, 0));
  select * into f from public.content_fields where id = p_field_id for update;
  if found and f.academy_id <> p_academy_id then raise exception 'not_found'; end if;
  if found and f.retired_at is not null then raise exception 'field_retired'; end if;
  if exists(select 1 from public.content_fields where academy_id = p_academy_id and retired_at is null and lower(name) = lower(n) and id <> p_field_id) then
    raise exception 'field_name_taken';
  end if;
  if found then update public.content_fields set name = n where id = p_field_id;
  else insert into public.content_fields (id, academy_id, name, created_by) values (p_field_id, p_academy_id, n, auth.uid());
  end if;
  return p_field_id;
end $$;

-- Creates an option of an active field with the caller's id, or renames it.
create function public.save_content_field_option(p_academy_id uuid, p_field_id uuid, p_option_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare f public.content_fields; o public.content_field_options; n text := edra_private.content_field_name(p_name);
begin
  perform edra_private.content_actor(p_academy_id, true);
  if p_option_id is null then raise exception 'validation'; end if;
  perform pg_advisory_xact_lock(hashtextextended('content-fields:' || p_academy_id::text, 0));
  select * into f from public.content_fields where id = p_field_id and academy_id = p_academy_id for share;
  if not found then raise exception 'not_found'; end if;
  if f.retired_at is not null then raise exception 'field_retired'; end if;
  select * into o from public.content_field_options where id = p_option_id for update;
  if found and o.field_id <> f.id then raise exception 'not_found'; end if;
  if found and o.retired_at is not null then raise exception 'field_retired'; end if;
  if exists(select 1 from public.content_field_options where field_id = f.id and retired_at is null and lower(name) = lower(n) and id <> p_option_id) then
    raise exception 'field_name_taken';
  end if;
  if found then update public.content_field_options set name = n where id = p_option_id;
  else insert into public.content_field_options (id, academy_id, field_id, name, created_by) values (p_option_id, p_academy_id, f.id, n, auth.uid());
  end if;
  return p_option_id;
end $$;

-- Retires a field (with p_option_id null) or one of its options. Units keep what they already use.
create function public.retire_content_field(p_academy_id uuid, p_field_id uuid, p_option_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform edra_private.content_actor(p_academy_id, true);
  perform 1 from public.content_fields where id = p_field_id and academy_id = p_academy_id;
  if not found then raise exception 'not_found'; end if;
  if p_option_id is null then
    update public.content_fields set retired_at = coalesce(retired_at, now()) where id = p_field_id;
  else
    update public.content_field_options set retired_at = coalesce(retired_at, now()) where id = p_option_id and field_id = p_field_id;
    if not found then raise exception 'not_found'; end if;
  end if;
end $$;

-- Every draft write, whichever command makes it. Row locks on the entries serialize with retirement.
create function edra_private.content_unit_fields() returns trigger
language plpgsql security definer set search_path = '' as $$
declare selections jsonb := coalesce(new.draft -> 'fields', '{}'::jsonb); prior jsonb := '{}'::jsonb; entry record; active boolean;
begin
  if tg_op = 'UPDATE' then prior := coalesce(old.draft -> 'fields', '{}'::jsonb); end if;
  if jsonb_typeof(selections) is distinct from 'object' then raise exception 'validation'; end if;
  for entry in select key, value from jsonb_each(selections) loop
    if jsonb_typeof(entry.value) is distinct from 'string'
      or entry.key !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      or entry.value #>> '{}' !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then raise exception 'validation'; end if;
    select o.retired_at is null and f.retired_at is null into active
      from public.content_field_options o join public.content_fields f on f.id = o.field_id and f.academy_id = o.academy_id
      where o.id = (entry.value #>> '{}')::uuid and f.id = entry.key::uuid and o.academy_id = new.academy_id
      for share of o, f;
    if not found then raise exception 'invalid_field_option'; end if;
    if not active and prior ->> entry.key is distinct from entry.value #>> '{}' then raise exception 'field_option_retired'; end if;
  end loop;
  return new;
end $$;
create trigger content_unit_fields_check before insert or update of draft on public.content_units
  for each row execute function edra_private.content_unit_fields();

do $$
declare definition text; updated text;
begin
  definition := pg_get_functiondef('edra_private.content_shape()'::regprocedure);
  updated := replace(definition, $r$array['title','description','items','accessDays','couponTypeId','prerequisites']$r$,
    $r$array['title','description','items','accessDays','couponTypeId','prerequisites','fields']$r$);
  if updated = definition then raise exception 'Content shape validator changed'; end if;
  execute updated;
  -- Copies are new units: they start unassigned, like their labels.
  definition := pg_get_functiondef('public.copy_content_unit(uuid,uuid,uuid,text,uuid,uuid)'::regprocedure);
  updated := replace(definition, $r$(doc-array['couponTypeId','prerequisites'])$r$, $r$(doc-array['couponTypeId','prerequisites','fields'])$r$);
  if updated = definition then raise exception 'Content copy policy changed'; end if;
  execute updated;
end $$;

-- The student course list. p_scope 'courses' keeps units with active or expired access (My courses);
-- 'discover' keeps every eligible release. p_fields is {"<field id>": ["<option id>", ...]}: any option
-- within a field, every listed field. p_group orders by that field's options (by name, Unassigned last)
-- before the usual order: expiring access first, soonest first, then newest publication.
-- `fields` lists the choices present in the scoped list before field filters, so they can be changed.
drop function public.list_my_content_units(uuid, integer, integer, text);
create function public.list_my_content_units(p_academy_id uuid, p_offset integer default 0, p_limit integer default 24, p_search text default '',
  p_scope text default 'discover', p_fields jsonb default '{}'::jsonb, p_group uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare record_id uuid; year_id uuid; r public.annual_student_records; result jsonb; filter record;
begin
  if edra_auth.session_allowed() is not true or auth.uid() is null then raise exception 'student_unavailable'; end if;
  if p_offset is null or p_offset not between 0 and 100000 or p_limit is null or p_limit not between 1 and 100 or char_length(coalesce(p_search, '')) > 100
    or p_scope is null or p_scope not in ('discover', 'courses') or jsonb_typeof(p_fields) is distinct from 'object' then raise exception 'validation'; end if;
  if (select count(*) from jsonb_object_keys(p_fields)) > 20 then raise exception 'validation'; end if;
  for filter in select key, value from jsonb_each(p_fields) loop
    if filter.key !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' or jsonb_typeof(filter.value) is distinct from 'array'
      or jsonb_array_length(filter.value) not between 1 and 100
      or exists(select 1 from jsonb_array_elements(filter.value) o where jsonb_typeof(o) is distinct from 'string') then raise exception 'validation'; end if;
  end loop;
  select id into year_id from public.academic_years where academy_id = p_academy_id and closed_at is null;
  record_id := edra_private.student_caller_record(p_academy_id, year_id);
  if record_id is null then raise exception 'student_unavailable'; end if;
  select * into strict r from public.annual_student_records where id = record_id;
  with candidates as (
    select u.id, v.document, v.published_at, coalesce(v.document -> 'fields', '{}'::jsonb) as fields, edra_private.learning_state(record_id, u.id) as access
    from public.content_units u
    join public.content_programs p on p.id = u.program_id
    join public.content_revisions v on v.unit_id = u.id and v.revision = u.published_revision
    where u.academy_id = p_academy_id and u.state = 'published' and p.academic_year_id = year_id
      and p.level_id = r.level_id and (p.track_id is null or p.track_id = r.track_id)
      and (coalesce(p_search, '') = '' or position(lower(btrim(p_search)) in lower(v.document ->> 'title')) > 0)
  ), scoped as (
    select * from candidates where p_scope = 'discover' or access ->> 'status' in ('active', 'expired')
  ), choices as (
    select distinct f.id as field_id, f.name as field_name, o.id as option_id, o.name as option_name
    from scoped s cross join lateral jsonb_each_text(s.fields) e(field_key, option_key)
    join public.content_fields f on f.id::text = e.field_key and f.academy_id = p_academy_id
    join public.content_field_options o on o.id::text = e.option_key and o.field_id = f.id
  ), ranked as (
    select s.*, (s.access ->> 'expiresAt')::timestamptz as expires_at,
      row_number() over (order by (g.id is null), lower(g.name), g.id, (s.access ->> 'expiresAt')::timestamptz asc nulls last, s.published_at desc, s.id) as rank_no
    from scoped s
    left join public.content_field_options g on p_group is not null and g.field_id = p_group and g.academy_id = p_academy_id and g.id::text = s.fields ->> p_group::text
    where not exists(select 1 from jsonb_each(p_fields) w where not coalesce(w.value ? (s.fields ->> w.key), false))
  ), matches as (
    select * from ranked order by rank_no limit p_limit + 1 offset p_offset
  ), page as (
    select m.*, edra_private.content_unit_progress(m.id, record_id, m.document) as progress from matches m order by rank_no limit p_limit
  )
  select jsonb_build_object(
    'units', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'title', document ->> 'title', 'materialCount', jsonb_array_length(document -> 'items'), 'publishedAt', published_at,
      'access', access, 'progress', progress, 'fields', fields,
      'contents', (select coalesce(jsonb_agg(jsonb_build_object('kind', c.kind, 'total', c.total, 'completed', c.completed) order by c.kind), '[]')
        from (
          select case d ->> 'kind' when 'explanation' then 'video' when 'document' then 'document'
            else case when d ->> 'assessmentKind' = 'quiz' then 'exam' else d ->> 'assessmentKind' end end kind,
            count(*)::integer total,
            count(*) filter (where exists (select 1 from jsonb_array_elements(coalesce(progress -> 'items', '[]')) pi
              where pi ->> 'itemId' = d ->> 'id' and (pi ->> 'completed')::boolean))::integer completed
          from jsonb_array_elements(coalesce(document -> 'items', '[]')) d
          where d ->> 'kind' in ('explanation', 'document') or (d ->> 'kind' = 'assessment' and d ->> 'assessmentKind' in ('assignment', 'quiz', 'exam'))
          group by 1
        ) c)
    ) order by rank_no) from page), '[]'::jsonb),
    'hasMore', (select count(*) > p_limit from matches),
    'fields', coalesce((select jsonb_agg(jsonb_build_object('id', field_id, 'name', field_name, 'options', options) order by lower(field_name), field_id)
      from (select field_id, field_name, jsonb_agg(jsonb_build_object('id', option_id, 'name', option_name) order by lower(option_name), option_id) as options
        from choices group by field_id, field_name) grouped), '[]'::jsonb)
  ) into result;
  return result;
end $$;

revoke all on function public.save_content_field(uuid, uuid, text), public.save_content_field_option(uuid, uuid, uuid, text),
  public.retire_content_field(uuid, uuid, uuid), public.list_my_content_units(uuid, integer, integer, text, text, jsonb, uuid) from public, anon;
grant execute on function public.save_content_field(uuid, uuid, text), public.save_content_field_option(uuid, uuid, uuid, text),
  public.retire_content_field(uuid, uuid, uuid), public.list_my_content_units(uuid, integer, integer, text, text, jsonb, uuid) to authenticated;
revoke all on function edra_private.content_field_name(text), edra_private.content_unit_fields() from public, anon, authenticated;

commit;
