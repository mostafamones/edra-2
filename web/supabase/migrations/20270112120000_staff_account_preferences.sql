-- Account-level staff notification preferences for the staff app (`/api/v1/account/preferences`).
-- Time format stays on public.profiles.time_format (shared with web). A missing row means every flag is on.
-- push_messages gates ordinary concern messages, push_mentions mentions and push_added being added to a concern;
-- the staff native push claim reads them at delivery time.

begin;

create table public.staff_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  push_messages boolean not null default true,
  push_mentions boolean not null default true,
  push_added boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.staff_preferences enable row level security;

-- Own row, own allowed session (recovery-only and revoked sessions are refused), as for student preferences.
create function public.can_access_staff_preferences(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and auth.uid() = p_user_id
    and edra_auth.session_allowed();
$$;

revoke all on function public.can_access_staff_preferences(uuid) from public, anon;
grant execute on function public.can_access_staff_preferences(uuid) to authenticated;

create policy staff_preferences_select_own
  on public.staff_preferences
  for select
  to authenticated
  using (public.can_access_staff_preferences(user_id));

create policy staff_preferences_insert_own
  on public.staff_preferences
  for insert
  to authenticated
  with check (public.can_access_staff_preferences(user_id));

create policy staff_preferences_update_own
  on public.staff_preferences
  for update
  to authenticated
  using (public.can_access_staff_preferences(user_id))
  with check (public.can_access_staff_preferences(user_id));

revoke all on table public.staff_preferences from public, anon, authenticated;
grant select, insert, update on table public.staff_preferences to authenticated;
grant all on table public.staff_preferences to service_role;

commit;
