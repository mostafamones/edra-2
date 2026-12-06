-- Default unit types: Revision and Prerequisites.
--
-- * Every new academy starts with both, like its default labels.
-- * Existing academies with no unit types at all (active or retired) get both now. An academy that already
--   has any type keeps its catalog as it is, so deliberate choices and retirements are not undone.
-- * Units are not assigned a type. Defaults have no creator.
begin;

create function edra_private.add_default_content_types(p_academy_id uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.content_types (id, academy_id, name)
  select gen_random_uuid(), p_academy_id, defaults.name
  from (values ('Revision'), ('Prerequisites')) as defaults(name)
  where not exists (select 1 from public.content_types t where t.academy_id = p_academy_id and t.retired_at is null and lower(t.name) = lower(defaults.name));
$$;

create function edra_private.academy_default_content_types() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform edra_private.add_default_content_types(new.id);
  return null;
end $$;

revoke all on function edra_private.add_default_content_types(uuid) from public, anon, authenticated;
revoke all on function edra_private.academy_default_content_types() from public, anon, authenticated;

create trigger academies_default_content_types after insert on public.academies
for each row execute function edra_private.academy_default_content_types();

select edra_private.add_default_content_types(a.id)
from public.academies a
where not exists (select 1 from public.content_types t where t.academy_id = a.id);

commit;
