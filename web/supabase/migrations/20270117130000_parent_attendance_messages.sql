-- Parent attendance messages for every status (owner decision, 2026-12-28).
--
-- * Present and Late now message parents too, from the existing explanation_access effect (created
--   once per student and session for Present/Late, including walk-ins and optional sessions).
--   Absent still messages only for expected students in mandatory sessions (absence_event).
-- * Excused comes from the parent, so it never messages: an absence corrected to Excused (or Not
--   recorded) stops an unsent absence and sends no correction. Corrections to Present or Late keep
--   the absence correction message.
-- * A reported absence corrected to Present or Late sends only the correction, not a second message.
-- * Parent messages default to English (owner decision, 2026-12-28).
-- * Present/Late corrected away before sending (for example to Absent) stops the unsent message.

alter type public.parent_message_kind add value if not exists 'present';
alter type public.parent_message_kind add value if not exists 'late';

create or replace function edra_private.parent_attendance_effect() returns trigger
language plpgsql security definer set search_path = '' as $$
declare effect public.attendance_effects; target public.sessions; item public.attendance_publication_items; reported public.parent_messages;
  published timestamptz;
begin
  if not (new.effect_type in ('absence_event', 'explanation_access')
      or (new.effect_type = 'revocation_review' and new.reverses in ('absence_event', 'explanation_access'))) then
    return null;
  end if;
  -- Read-only check: processed_at stays with the effect's own consumers, as for assessment effects.
  if not edra_private.attendance_effect_pending(new.id) then return null; end if;
  select * into strict effect from public.attendance_effects where id = new.id;
  select * into strict target from public.sessions where id = effect.session_id;
  select * into strict item from public.attendance_publication_items
  where publication_id = effect.publication_id and annual_student_record_id = effect.annual_student_record_id;
  published := (select published_at from public.attendance_publications where id = effect.publication_id);

  if effect.effect_type = 'absence_event' then
    perform edra_private.enqueue_parent_message(effect.annual_student_record_id, 'absence', 'attendance_effect:' || effect.id,
      target.id, published, jsonb_build_object('title', target.schedule_title, 'date', target.started_at));
    return null;
  end if;

  if effect.effect_type = 'explanation_access' then
    -- An absence the parent was already told about is corrected by its own correction message instead.
    if item.status in ('present', 'late') and not exists (select 1 from public.parent_messages m
        where m.session_id = target.id and m.annual_student_record_id = effect.annual_student_record_id and m.kind = 'absence'
          and m.status not in ('queued', 'stopped', 'failed')) then
      perform edra_private.enqueue_parent_message(effect.annual_student_record_id, item.status::text::public.parent_message_kind,
        'attendance_effect:' || effect.id, target.id, published, jsonb_build_object('title', target.schedule_title, 'date', target.started_at));
    end if;
    return null;
  end if;

  if effect.reverses = 'explanation_access' then
    update public.parent_messages set status = 'stopped', status_reason = 'corrected', updated_at = clock_timestamp()
    where session_id = target.id and annual_student_record_id = effect.annual_student_record_id
      and kind::text in ('present', 'late') and status = 'queued';
    return null;
  end if;

  -- A correction of an absence: an unsent report is stopped; a reported one is corrected, unless the
  -- student is now Excused (from the parent) or Not recorded, which sends nothing.
  select * into reported from public.parent_messages
  where session_id = target.id and annual_student_record_id = effect.annual_student_record_id and kind = 'absence'
  order by created_at desc limit 1 for update;
  if not found then return null; end if;
  if reported.status = 'queued' then
    update public.parent_messages set status = 'stopped', status_reason = 'corrected', updated_at = clock_timestamp()
    where id = reported.id;
  elsif reported.status not in ('failed', 'stopped') and item.status in ('present', 'late') then
    perform edra_private.enqueue_parent_message(effect.annual_student_record_id, 'absence_correction', 'attendance_effect:' || effect.id,
      target.id, published, jsonb_build_object('title', target.schedule_title, 'date', target.started_at, 'status', item.status));
  end if;
  return null;
end $$;
revoke all on function edra_private.parent_attendance_effect() from public, anon, authenticated, service_role;

-- One Edra library option for a matched set of update types (Attendance, Results), in one write.
create function public.set_parent_message_wording(p_academy_id uuid, p_kinds public.parent_message_kind[], p_option smallint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not edra_private.parent_sender_editor(p_academy_id) then raise exception using errcode = 'P0001', message = 'forbidden'; end if;
  if p_option is null or p_option not between 1 and 10 or coalesce(cardinality(p_kinds), 0) not between 1 and 10 then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  insert into public.parent_message_template_choices as c (academy_id, kind, edra_option)
  select p_academy_id, k, p_option from unnest(p_kinds) k
  on conflict (academy_id, kind) do update set edra_option = excluded.edra_option, updated_at = clock_timestamp();
  return public.get_parent_message_settings(p_academy_id);
end $$;
revoke all on function public.set_parent_message_wording(uuid, public.parent_message_kind[], smallint) from public, anon;
grant execute on function public.set_parent_message_wording(uuid, public.parent_message_kind[], smallint) to authenticated;

-- English is the default message language.
alter table public.parent_message_senders alter column language set default 'en';

create or replace function public.get_parent_message_settings(p_academy_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.parent_message_senders; editor boolean;
begin
  if auth.uid() is null or public.academy_role_for(p_academy_id) is null then raise exception using errcode = 'P0001', message = 'forbidden'; end if;
  if not public.is_academy_manager(p_academy_id) then
    return jsonb_build_object('development', edra_private.parent_messages_blocked(p_academy_id));
  end if;
  editor := edra_private.parent_sender_editor(p_academy_id);
  select * into s from public.parent_message_senders where academy_id = p_academy_id;
  return jsonb_build_object(
    'development', edra_private.parent_messages_blocked(p_academy_id),
    'canEdit', editor,
    'provider', coalesce(s.provider, 'edra'),
    'language', coalesce(s.language, 'en'),
    'account', case when s.phone_number_id is null then null else jsonb_build_object(
      'phoneNumberId', s.phone_number_id, 'businessAccountId', s.business_account_id,
      'displayPhone', s.display_phone, 'verifiedName', s.verified_name, 'quality', s.quality_rating,
      'tokenExpiresAt', s.token_expires_at, 'directSend', s.direct_send, 'directSendRejectedAt', s.direct_send_rejected_at,
      'health', s.health, 'healthCode', s.health_code, 'healthDetail', s.health_detail, 'checkedAt', s.checked_at,
      'webhookKey', case when editor then s.webhook_key end, 'webhookReceivedAt', s.webhook_received_at,
      'verifyToken', case when editor then edra_private.read_secret(s.verify_token_secret_id) end) end,
    'choices', (select coalesce(jsonb_object_agg(c.kind::text, jsonb_build_object('edraOption', c.edra_option, 'ownName', c.own_name,
        'ownLanguage', c.own_language, 'ownStatus', c.own_status, 'ownProblem', c.own_problem)), '{}'::jsonb)
      from public.parent_message_template_choices c where c.academy_id = p_academy_id));
end $$;

create or replace function public.parent_message_senders_for(p_academy_ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'academyId', a.id,
    'provider', coalesce(s.provider, 'edra'),
    'language', coalesce(s.language, 'en'),
    'directSend', coalesce(s.direct_send, false),
    'phoneNumberId', s.phone_number_id,
    'businessAccountId', s.business_account_id,
    'accessToken', edra_private.read_secret(s.token_secret_id),
    'choices', (select coalesce(jsonb_object_agg(c.kind::text, jsonb_build_object('edraOption', c.edra_option, 'ownName', c.own_name,
        'ownLanguage', c.own_language, 'ownStatus', c.own_status)), '{}'::jsonb)
      from public.parent_message_template_choices c where c.academy_id = a.id))), '[]'::jsonb)
  from public.academies a left join public.parent_message_senders s on s.academy_id = a.id
  where a.id = any (p_academy_ids);
$$;
