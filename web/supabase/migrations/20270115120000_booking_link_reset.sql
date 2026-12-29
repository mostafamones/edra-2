-- Booking link reset: managers replace the academy's booking token. The old link stops working at once;
-- registrations already made keep their records and receipts (receipts never reference the token).
begin;

create function public.reset_student_booking_link(p_academy_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or not edra_auth.session_allowed() or not public.is_academy_manager(p_academy_id) then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  insert into public.student_booking_links as l (academy_id, token, created_by)
  values (p_academy_id, edra_private.new_student_invite_token(), actor)
  on conflict (academy_id) do update set token = excluded.token, created_at = now(), created_by = excluded.created_by;
  return edra_private.student_booking_settings_json(p_academy_id);
end;
$$;

revoke all on function public.reset_student_booking_link(uuid) from public, anon;
grant execute on function public.reset_student_booking_link(uuid) to authenticated;

commit;
