-- Each academy's staff room is named after the academy and follows its renames.
create or replace function edra_private.guard_staff_room() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.staff_room and (new.status <> 'ongoing' or not new.staff_room or (new.title <> old.title
      and new.title is distinct from (select name from public.academies where id = new.academy_id))) then
    perform edra_private.concern_fail('not_permitted');
  end if;
  return new;
end $$;

do $$
declare def text := pg_get_functiondef('edra_private.join_staff_room(uuid,uuid,timestamptz)'::regprocedure);
begin
  if position('p_academy_id, ''Staff'', founder, true)' in def) = 0 then raise exception 'join_staff_room changed shape'; end if;
  execute replace(def, 'p_academy_id, ''Staff'', founder, true)',
    'p_academy_id, (select name from public.academies where id = p_academy_id), founder, true)');
end $$;

create function edra_private.rename_staff_room() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.concerns set title = new.name where academy_id = new.id and staff_room and title <> new.name;
  return null;
end $$;
create trigger academies_staff_room_name after update of name on public.academies
  for each row when (old.name is distinct from new.name) execute function edra_private.rename_staff_room();
revoke all on function edra_private.rename_staff_room(), edra_private.guard_staff_room() from public, anon, authenticated;

update public.concerns c set title = a.name from public.academies a
  where c.academy_id = a.id and c.staff_room and c.title <> a.name;
