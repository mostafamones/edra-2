-- Student preferences RLS policies called edra_auth.session_allowed() directly, which authenticated
-- cannot execute. Wrap the own-session check in a security-definer helper, matching other RLS helpers.
begin;

create or replace function public.can_access_student_preferences(p_user_id uuid)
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

revoke all on function public.can_access_student_preferences(uuid) from public, anon;
grant execute on function public.can_access_student_preferences(uuid) to authenticated;

drop policy student_preferences_select_own on public.student_preferences;
create policy student_preferences_select_own
  on public.student_preferences
  for select
  to authenticated
  using (public.can_access_student_preferences(user_id));

drop policy student_preferences_insert_own on public.student_preferences;
create policy student_preferences_insert_own
  on public.student_preferences
  for insert
  to authenticated
  with check (public.can_access_student_preferences(user_id));

drop policy student_preferences_update_own on public.student_preferences;
create policy student_preferences_update_own
  on public.student_preferences
  for update
  to authenticated
  using (public.can_access_student_preferences(user_id))
  with check (public.can_access_student_preferences(user_id));

commit;
