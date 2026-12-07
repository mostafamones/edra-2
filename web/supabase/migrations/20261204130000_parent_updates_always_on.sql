-- Owner decision, 2026-12-04: every student always has a report link, and academic WhatsApp updates
-- are always on for the record's current parent phone (no opt-in, no academy switch).
--
-- * get_parent_report_link creates the current link when a record that can open one has none.
-- * The recipient is the record's current parent phone. A number change still stops messages queued
--   for the old number, and dispatch still rechecks the phone, archival and development academies.
-- * The opt-in and setting RPCs are removed. Their tables stay as preserved history.

begin;

create or replace function public.get_parent_report_link(p_academy_id uuid, p_record_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare r public.annual_student_records;
begin
  if auth.uid() is null or not public.is_academy_manager(p_academy_id) then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  select * into r from public.annual_student_records where id = p_record_id and academy_id = p_academy_id;
  if not found then raise exception using errcode = 'P0001', message = 'not_found'; end if;
  if (edra_private.parent_report_link_json(r.id)->>'available')::boolean
    and not exists (select 1 from public.parent_report_links where annual_student_record_id = r.id and closed_at is null) then
    -- Serialized and retry-safe through the record lock in change_parent_report_link.
    return public.change_parent_report_link(p_academy_id, p_record_id, 'create');
  end if;
  return edra_private.parent_report_link_json(r.id);
end $$;

create or replace function edra_private.parent_messages_blocked(p_academy_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from edra_private.dev_runs r where r.academy_id = p_academy_id);
$$;

create or replace function edra_private.parent_message_recipient(p_record_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select parent_phone from public.annual_student_records where id = p_record_id;
$$;

create or replace function public.get_parent_message_settings(p_academy_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.academy_role_for(p_academy_id) is null then raise exception using errcode = 'P0001', message = 'forbidden'; end if;
  return jsonb_build_object('development', edra_private.parent_messages_blocked(p_academy_id));
end $$;

drop function public.set_parent_message_settings(uuid, boolean);
drop function public.set_parent_message_consent(uuid, uuid, boolean);
drop function public.get_parent_message_consent(uuid, uuid);

commit;
