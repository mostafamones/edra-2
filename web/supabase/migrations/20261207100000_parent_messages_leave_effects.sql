-- Parent messages no longer mark attendance effects processed. The enqueue trigger only checks that
-- the effect is still pending (not archived or suppressed); processed_at stays for the effect's own
-- consumers, so session archival still suppresses a pending absence effect.

create or replace function edra_private.parent_attendance_effect() returns trigger
language plpgsql security definer set search_path = '' as $$
declare effect public.attendance_effects; target public.sessions; item public.attendance_publication_items; reported public.parent_messages;
begin
  if not (new.effect_type = 'absence_event' or (new.effect_type = 'revocation_review' and new.reverses = 'absence_event')) then
    return null;
  end if;
  -- Read-only check: processed_at stays with the effect's own consumers, as for assessment effects.
  if not edra_private.attendance_effect_pending(new.id) then return null; end if;
  select * into strict effect from public.attendance_effects where id = new.id;
  select * into strict target from public.sessions where id = effect.session_id;
  select * into strict item from public.attendance_publication_items
  where publication_id = effect.publication_id and annual_student_record_id = effect.annual_student_record_id;

  if effect.effect_type = 'absence_event' then
    perform edra_private.enqueue_parent_message(effect.annual_student_record_id, 'absence', 'attendance_effect:' || effect.id,
      target.id, (select published_at from public.attendance_publications where id = effect.publication_id),
      jsonb_build_object('title', target.schedule_title, 'date', target.started_at));
    return null;
  end if;

  -- A correction of an absence: an unsent report is stopped, a reported one is corrected.
  select * into reported from public.parent_messages
  where session_id = target.id and annual_student_record_id = effect.annual_student_record_id and kind = 'absence'
  order by created_at desc limit 1 for update;
  if not found then return null; end if;
  if reported.status = 'queued' then
    update public.parent_messages set status = 'stopped', status_reason = 'corrected', updated_at = clock_timestamp()
    where id = reported.id;
  elsif reported.status not in ('failed', 'stopped') then
    perform edra_private.enqueue_parent_message(effect.annual_student_record_id, 'absence_correction', 'attendance_effect:' || effect.id,
      target.id, (select published_at from public.attendance_publications where id = effect.publication_id),
      jsonb_build_object('title', target.schedule_title, 'date', target.started_at, 'status', item.status));
  end if;
  return null;
end $$;
