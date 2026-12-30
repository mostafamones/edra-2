-- Account deletion also erases the per-account push and notification state added after delete_my_account():
-- staff app push devices, web push subscriptions, staff notification preferences and concern focus rows.
-- They cascade only from profiles, which deletion anonymizes rather than removes, so they were left behind.
-- Academy history (concern participants, reactions, messages) still keeps the anonymized profile reference.

begin;

create or replace function public.delete_my_account()
returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null or not edra_auth.session_allowed() then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if exists (select 1 from public.academy_memberships where user_id = me and role = 'owner') then
    raise exception using errcode = 'P0001', message = 'owner_must_transfer';
  end if;

  delete from public.academy_memberships where user_id = me;
  delete from public.student_profiles where user_id = me;
  delete from public.account_contact_changes where user_id = me;
  delete from public.account_password_challenges where user_id = me;
  delete from public.staff_push_devices where user_id = me;
  delete from public.push_subscriptions where user_id = me;
  delete from public.staff_preferences where user_id = me;
  delete from edra_private.concern_focus where user_id = me;
  update public.profiles set full_name = 'Deleted user', display_name = null, avatar_path = null, updated_at = now()
  where id = me;

  perform set_config('edra.deleting_account', me::text, true);
  -- Erasing the phone also clears profiles.phone through the sync trigger.
  update auth.users set phone = null, phone_confirmed_at = null, email = null, email_confirmed_at = null,
    encrypted_password = '', raw_user_meta_data = '{}'::jsonb, banned_until = 'infinity', updated_at = now()
  where id = me;
  delete from auth.identities where user_id = me;
  delete from auth.sessions where user_id = me;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

commit;
