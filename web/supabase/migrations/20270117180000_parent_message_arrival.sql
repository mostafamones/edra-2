-- Parent attendance messages name the arrival time (owner decision, 2026-12-29).
--
-- * Present and Late messages carry the student's first QR check-in (`checkedInAt`, null when the
--   student was marked manually, which records no arrival time). Edra's wordings then send their
--   check-in version with the time; an academy's own templates keep their fixed parameters.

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
        'attendance_effect:' || effect.id, target.id, published, jsonb_build_object('title', target.schedule_title, 'date', target.started_at,
          'checkedInAt', (select a.checked_in_at from public.attendance_records a
            where a.session_id = target.id and a.annual_student_record_id = effect.annual_student_record_id)));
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
