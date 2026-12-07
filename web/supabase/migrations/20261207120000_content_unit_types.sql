-- Academy-defined unit types (such as Revision), separate from unit fields.
--
-- * content_types: one academy-wide catalog shared by every program and year. Managers (Owner, Head
--   Admin, Admin) create, rename and retire types through the commands below; staff read them under
--   RLS; nobody writes the table directly. Types are never deleted, so a unit's type always resolves to
--   a name. Names are trimmed and unique among active types.
-- * A unit has at most one type, kept in its working document as `typeId`, so it saves, versions,
--   schedules and publishes with the rest of the unit. Documents without `typeId` have no type.
-- * content_unit_type_check validates every draft write: the type belongs to the unit's academy, and a
--   new choice must be active. A type the stored draft already had may stay after retirement.
-- * Whole-unit copies start without a type.
-- * list_my_content_units returns each unit's published type ({id, name} or null) for the student card.
--   Students filter and group by fields only.
begin;

create table public.content_types (
  id uuid primary key,
  academy_id uuid not null references public.academies (id) on delete cascade,
  name text not null constraint content_types_name_check check (name = btrim(name) and char_length(name) between 1 and 60 and name !~ '[[:cntrl:]]'),
  retired_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index content_types_active_name_key on public.content_types (academy_id, lower(name)) where retired_at is null;
create index content_types_academy_idx on public.content_types (academy_id);

alter table public.content_types enable row level security;
revoke all on public.content_types from public, anon, authenticated;
grant select on public.content_types to authenticated;
create policy content_types_select_staff on public.content_types for select to authenticated using (public.is_academy_member(academy_id));

-- Creates a type with the caller's id, or renames it; a retry with the same id and name changes nothing.
create function public.save_content_type(p_academy_id uuid, p_type_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t public.content_types; n text := edra_private.content_field_name(p_name);
begin
  perform edra_private.content_actor(p_academy_id, true);
  if p_type_id is null then raise exception 'validation'; end if;
  perform pg_advisory_xact_lock(hashtextextended('content-types:' || p_academy_id::text, 0));
  select * into t from public.content_types where id = p_type_id for update;
  if found and t.academy_id <> p_academy_id then raise exception 'not_found'; end if;
  if found and t.retired_at is not null then raise exception 'field_retired'; end if;
  if exists(select 1 from public.content_types where academy_id = p_academy_id and retired_at is null and lower(name) = lower(n) and id <> p_type_id) then
    raise exception 'field_name_taken';
  end if;
  if found then update public.content_types set name = n where id = p_type_id;
  else insert into public.content_types (id, academy_id, name, created_by) values (p_type_id, p_academy_id, n, auth.uid());
  end if;
  return p_type_id;
end $$;

-- Retires a type. Units keep it until it is cleared.
create function public.retire_content_type(p_academy_id uuid, p_type_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform edra_private.content_actor(p_academy_id, true);
  update public.content_types set retired_at = coalesce(retired_at, now()) where id = p_type_id and academy_id = p_academy_id;
  if not found then raise exception 'not_found'; end if;
end $$;

-- Every draft write, whichever command makes it. The row lock on the type serializes with retirement.
create function edra_private.content_unit_type() returns trigger
language plpgsql security definer set search_path = '' as $$
declare chosen jsonb := new.draft -> 'typeId'; prior text; active boolean;
begin
  if chosen is null then return new; end if;
  if tg_op = 'UPDATE' then prior := old.draft ->> 'typeId'; end if;
  if jsonb_typeof(chosen) is distinct from 'string'
    or chosen #>> '{}' !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then raise exception 'validation'; end if;
  select t.retired_at is null into active from public.content_types t
    where t.id = (chosen #>> '{}')::uuid and t.academy_id = new.academy_id for share;
  if not found then raise exception 'invalid_unit_type'; end if;
  if not active and prior is distinct from chosen #>> '{}' then raise exception 'unit_type_retired'; end if;
  return new;
end $$;
create trigger content_unit_type_check before insert or update of draft on public.content_units
  for each row execute function edra_private.content_unit_type();

do $$
declare definition text; updated text;
begin
  definition := pg_get_functiondef('edra_private.content_shape()'::regprocedure);
  updated := replace(definition, $r$array['title','description','items','accessDays','couponTypeId','prerequisites','fields']$r$,
    $r$array['title','description','items','accessDays','couponTypeId','prerequisites','fields','typeId']$r$);
  if updated = definition then raise exception 'Content shape validator changed'; end if;
  execute updated;
  -- Copies are new units: they start without a type, like their fields and labels.
  definition := pg_get_functiondef('public.copy_content_unit(uuid,uuid,uuid,text,uuid,uuid)'::regprocedure);
  updated := replace(definition, $r$(doc-array['couponTypeId','prerequisites','fields'])$r$, $r$(doc-array['couponTypeId','prerequisites','fields','typeId'])$r$);
  if updated = definition then raise exception 'Content copy policy changed'; end if;
  execute updated;
  -- The student card names the published type; retired types still resolve.
  definition := pg_get_functiondef('public.list_my_content_units(uuid,integer,integer,text,text,jsonb,uuid)'::regprocedure);
  updated := replace(definition, $r$'access', access, 'progress', progress, 'fields', fields,$r$,
    $r$'access', access, 'progress', progress, 'fields', fields,
      'type', (select jsonb_build_object('id', t.id, 'name', t.name) from public.content_types t where t.id::text = document ->> 'typeId' and t.academy_id = p_academy_id),$r$);
  if updated = definition then raise exception 'Student course list changed'; end if;
  execute updated;
end $$;

revoke all on function public.save_content_type(uuid, uuid, text), public.retire_content_type(uuid, uuid) from public, anon;
grant execute on function public.save_content_type(uuid, uuid, text), public.retire_content_type(uuid, uuid) to authenticated;
revoke all on function edra_private.content_unit_type() from public, anon, authenticated;

commit;
