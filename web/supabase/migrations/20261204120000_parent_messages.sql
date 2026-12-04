-- Academic WhatsApp updates to the opted-in primary parent contact (docs/product/domains/messages.md).
--
-- Enqueue: insert triggers on the existing official-effect outboxes (attendance absence and absence
-- correction effects, assignment and exam result effects) and on replacement records create one
-- durable parent_messages row per official event, keyed by source_key so a replayed effect never
-- enqueues twice. Content is frozen at the event. Attendance effects go through the existing claim
-- boundary (edra_private.claim_attendance_effect), which honors archive and synthetic suppression and
-- marks them processed; assessment effects keep processed_at for their own future consumers and
-- check the synthetic ledger directly. Nothing is enqueued while the academy has updates disabled,
-- for development academies, or without a current opt-in for the record's current parent phone.
-- Enqueue never calls the provider, so finalization and announcement never depend on it.
--
-- Stop: archiving a session stops its queued messages (restoration never resumes them); changing the
-- parent phone stops queued messages for the old number; an absence correction stops a still-queued
-- absence message instead of reporting it.
--
-- Dispatch (service role only): claim_parent_messages leases queued rows (skip locked), rechecks
-- settings, consent and contact, then records a pending attempt with its actual recipient. The
-- caller reports each attempt through complete_parent_message_attempt. A lease that expires while
-- sending becomes uncertain: the request may have reached the provider. Provider webhooks resolve
-- attempts (by provider message id, or by attempt id echoed in biz_opaque_callback_data for
-- uncertain attempts); each webhook event is processed once. Uncertain messages are never retried
-- automatically; managers retry only failed ones.

begin;

create type public.parent_message_kind as enum ('absence', 'absence_correction', 'recovery', 'result', 'result_correction');
create type public.parent_message_status as enum
  ('queued', 'sending', 'accepted', 'sent', 'delivered', 'read', 'failed', 'uncertain', 'stopped');

create table public.parent_message_settings (
  academy_id uuid primary key references public.academies (id) on delete cascade,
  enabled boolean not null default false,
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid not null references public.profiles (id)
);

-- Opt-in history. A consent applies only while its phone is the record's current parent phone.
create table public.parent_message_consents (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null,
  academic_year_id uuid not null,
  annual_student_record_id uuid not null,
  phone text not null check (phone ~ '^\+201[0125][0-9]{8}$'),
  opted_in_at timestamptz not null default clock_timestamp(),
  opted_in_by uuid not null references public.profiles (id),
  withdrawn_at timestamptz,
  withdrawn_by uuid references public.profiles (id),
  constraint parent_message_consents_withdrawn_shape check ((withdrawn_at is null) = (withdrawn_by is null)),
  foreign key (academy_id, academic_year_id, annual_student_record_id)
    references public.annual_student_records (academy_id, academic_year_id, id)
);
create unique index parent_message_consents_current on public.parent_message_consents (annual_student_record_id) where withdrawn_at is null;

create table public.parent_messages (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null,
  academic_year_id uuid not null,
  annual_student_record_id uuid not null,
  kind public.parent_message_kind not null,
  source_key text not null unique,
  session_id uuid references public.sessions (id),
  event_at timestamptz not null,
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  recipient_phone text not null check (recipient_phone ~ '^\+201[0125][0-9]{8}$'),
  status public.parent_message_status not null default 'queued',
  status_reason text,
  attempts integer not null default 0 check (attempts between 0 and 20),
  next_attempt_at timestamptz not null default clock_timestamp(),
  lease_until timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  foreign key (academy_id, academic_year_id, annual_student_record_id)
    references public.annual_student_records (academy_id, academic_year_id, id)
);
create index parent_messages_due_idx on public.parent_messages (next_attempt_at) where status = 'queued';
create index parent_messages_sending_idx on public.parent_messages (lease_until) where status = 'sending';
create index parent_messages_log_idx on public.parent_messages (academy_id, created_at desc, id desc);
create index parent_messages_session_idx on public.parent_messages (session_id) where status = 'queued';
create index parent_messages_record_idx on public.parent_messages (annual_student_record_id, kind);

create table public.parent_message_attempts (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.parent_messages (id),
  attempt integer not null check (attempt >= 1),
  recipient_phone text not null,
  requested_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz,
  provider_message_id text unique,
  outcome text not null default 'pending'
    check (outcome in ('pending', 'accepted', 'sent', 'delivered', 'read', 'failed', 'uncertain')),
  error_code text check (char_length(error_code) <= 100),
  error_detail text check (char_length(error_detail) <= 500),
  unique (message_id, attempt)
);

create table edra_private.parent_message_webhook_events (
  event_key text primary key check (char_length(event_key) <= 300),
  received_at timestamptz not null default clock_timestamp()
);

create function edra_private.reject_parent_message_delete() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception using errcode = 'P0001', message = 'validation', hint = 'Message history is preserved.'; end $$;
create trigger parent_messages_history before delete on public.parent_messages
for each row execute function edra_private.reject_parent_message_delete();
create trigger parent_message_attempts_history before delete on public.parent_message_attempts
for each row execute function edra_private.reject_parent_message_delete();
create trigger parent_message_consents_history before delete on public.parent_message_consents
for each row execute function edra_private.reject_parent_message_delete();

alter table public.parent_message_settings enable row level security;
alter table public.parent_message_consents enable row level security;
alter table public.parent_messages enable row level security;
alter table public.parent_message_attempts enable row level security;
alter table edra_private.parent_message_webhook_events enable row level security;
revoke all on public.parent_message_settings, public.parent_message_consents, public.parent_messages,
  public.parent_message_attempts from public, anon, authenticated;
revoke all on edra_private.parent_message_webhook_events from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Enqueue

create function edra_private.parent_messages_blocked(p_academy_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from edra_private.dev_runs r where r.academy_id = p_academy_id)
    or not coalesce((select enabled from public.parent_message_settings where academy_id = p_academy_id), false);
$$;

-- The phone a message may go to now: the current opt-in for the record's current parent phone.
create function edra_private.parent_message_recipient(p_record_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select r.parent_phone from public.annual_student_records r
  join public.parent_message_consents c on c.annual_student_record_id = r.id and c.withdrawn_at is null and c.phone = r.parent_phone
  where r.id = p_record_id;
$$;

create function edra_private.enqueue_parent_message(p_record_id uuid, p_kind public.parent_message_kind, p_source_key text,
  p_session_id uuid, p_event_at timestamptz, p_content jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.annual_student_records; phone text;
begin
  select * into r from public.annual_student_records where id = p_record_id;
  if not found or edra_private.parent_messages_blocked(r.academy_id) then return; end if;
  phone := edra_private.parent_message_recipient(r.id);
  if phone is null then return; end if;
  insert into public.parent_messages (academy_id, academic_year_id, annual_student_record_id, kind, source_key, session_id,
    event_at, content, recipient_phone)
  values (r.academy_id, r.academic_year_id, r.id, p_kind, p_source_key, p_session_id, p_event_at,
    jsonb_build_object('academy', (select name from public.academies where id = r.academy_id), 'student', r.full_name) || p_content,
    phone)
  on conflict (source_key) do nothing;
end $$;

create function edra_private.parent_attendance_effect() returns trigger
language plpgsql security definer set search_path = '' as $$
declare effect public.attendance_effects; target public.sessions; item public.attendance_publication_items; reported public.parent_messages;
begin
  if not (new.effect_type = 'absence_event' or (new.effect_type = 'revocation_review' and new.reverses = 'absence_event')) then
    return null;
  end if;
  effect := edra_private.claim_attendance_effect(new.id);
  if effect.id is null then return null; end if;
  update public.attendance_effects set processed_at = clock_timestamp() where id = effect.id;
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
create trigger parent_messages_enqueue after insert on public.attendance_effects
for each row execute function edra_private.parent_attendance_effect();

create function edra_private.parent_assignment_effect() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.assignment_result_publications;
begin
  if exists (select 1 from edra_private.dev_effect_suppressions d where d.source_table = 'assignment_result_effects' and d.effect_id = new.id) then
    return null;
  end if;
  select * into strict p from public.assignment_result_publications where id = new.publication_id;
  -- shortcut: only scored work (as in the report) is announced to parents; missing/excused work is not.
  if p.work_status not in ('submitted', 'late') then return null; end if;
  if p.revision > 1 and p.previous_total = p.total and p.previous_work_status in ('submitted', 'late') then return null; end if;
  perform edra_private.enqueue_parent_message(p.annual_student_record_id,
    case when p.revision > 1 and p.previous_work_status in ('submitted', 'late') then 'result_correction' else 'result' end::public.parent_message_kind,
    'assignment_result_effect:' || new.id, null, p.published_at,
    jsonb_build_object('type', 'assignment', 'title', (select title from public.assignments where id = p.assignment_id),
      'score', p.total, 'maxScore', p.max_score,
      'previousScore', case when p.previous_work_status in ('submitted', 'late') then p.previous_total end));
  return null;
end $$;
create trigger parent_messages_enqueue after insert on public.assignment_result_effects
for each row execute function edra_private.parent_assignment_effect();

create function edra_private.parent_exam_effect() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.exam_result_publications; previous numeric;
begin
  if new.effect_type = 'solutions_qualified' or exists (select 1 from edra_private.dev_effect_suppressions d
      where d.source_table = 'exam_result_effects' and d.effect_id = new.id) then
    return null;
  end if;
  select * into strict p from public.exam_result_publications where id = new.publication_id;
  select total into previous from public.exam_result_publications where id = p.previous_publication_id;
  if previous is not null and previous = p.total then return null; end if;
  perform edra_private.enqueue_parent_message(p.annual_student_record_id,
    case when previous is null then 'result' else 'result_correction' end::public.parent_message_kind,
    'exam_result_effect:' || new.id, null, p.published_at,
    jsonb_build_object('type', 'exam', 'title', (select title from public.exams where id = p.exam_id),
      'score', p.total, 'maxScore', p.max_score, 'previousScore', previous));
  return null;
end $$;
create trigger parent_messages_enqueue after insert on public.exam_result_effects
for each row execute function edra_private.parent_exam_effect();

create function edra_private.parent_replacement() returns trigger
language plpgsql security definer set search_path = '' as $$
declare original public.sessions;
begin
  select * into strict original from public.sessions where id = new.original_session_id;
  perform edra_private.enqueue_parent_message(new.annual_student_record_id, 'recovery', 'attendance_replacement:' || new.id,
    new.replacement_session_id, new.recorded_at,
    jsonb_build_object('title', original.schedule_title, 'date', original.started_at,
      'units', (select coalesce(jsonb_agg(i.title order by i.position), '[]'::jsonb) from public.session_taught_content i
        where i.session_id = original.id and i.unit_id = any (new.unit_ids))));
  return null;
end $$;
create trigger parent_messages_enqueue after insert on public.attendance_replacements
for each row execute function edra_private.parent_replacement();

create function edra_private.parent_messages_session_archived() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.parent_messages set status = 'stopped', status_reason = 'session_archived', updated_at = clock_timestamp()
  where session_id = new.id and status = 'queued';
  return null;
end $$;
create trigger parent_messages_session_archived after update of archived_at on public.sessions
for each row when (old.archived_at is null and new.archived_at is not null)
execute function edra_private.parent_messages_session_archived();

create function edra_private.parent_messages_phone_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.parent_messages set status = 'stopped', status_reason = 'number_changed', updated_at = clock_timestamp()
  where annual_student_record_id = new.id and status = 'queued' and recipient_phone <> new.parent_phone;
  return null;
end $$;
create trigger parent_messages_phone_changed after update of parent_phone on public.annual_student_records
for each row when (old.parent_phone is distinct from new.parent_phone)
execute function edra_private.parent_messages_phone_changed();

-- ---------------------------------------------------------------------------------------------
-- Dispatch (service role)

-- Leases due messages. p_allowed_phones restricts sending to authorized test recipients; others
-- stay queued. Returns [{messageId, attemptId, phone, kind, content}].
create function public.claim_parent_messages(p_limit integer, p_allowed_phones text[] default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.parent_messages; reason text; attempt_id uuid; claimed jsonb := '[]'::jsonb;
begin
  if p_limit is null or p_limit not between 1 and 100 then raise exception using errcode = 'P0001', message = 'validation'; end if;

  -- A request whose lease expired may have reached the provider.
  with expired as (
    update public.parent_messages set status = 'uncertain', status_reason = 'lease_expired', lease_until = null, updated_at = clock_timestamp()
    where status = 'sending' and lease_until < clock_timestamp() returning id, attempts
  )
  update public.parent_message_attempts a set outcome = 'uncertain', completed_at = clock_timestamp()
  from expired e where a.message_id = e.id and a.attempt = e.attempts and a.outcome = 'pending';

  for m in
    select * from public.parent_messages
    where status = 'queued' and next_attempt_at <= clock_timestamp()
      and (p_allowed_phones is null or recipient_phone = any (p_allowed_phones))
    order by next_attempt_at, id limit p_limit for update skip locked
  loop
    reason := case
      when edra_private.parent_messages_blocked(m.academy_id) then 'disabled'
      when public.dev_delivery_blocked(null, m.recipient_phone) then 'development'
      when m.session_id is not null and exists (select 1 from public.sessions s where s.id = m.session_id and s.archived_at is not null) then 'session_archived'
      when edra_private.parent_message_recipient(m.annual_student_record_id) is distinct from m.recipient_phone then
        case when exists (select 1 from public.annual_student_records r where r.id = m.annual_student_record_id and r.parent_phone <> m.recipient_phone)
          then 'number_changed' else 'consent_withdrawn' end
    end;
    if reason is not null then
      update public.parent_messages set status = 'stopped', status_reason = reason, updated_at = clock_timestamp() where id = m.id;
      continue;
    end if;
    insert into public.parent_message_attempts (message_id, attempt, recipient_phone)
    values (m.id, m.attempts + 1, m.recipient_phone) returning id into attempt_id;
    update public.parent_messages set status = 'sending', status_reason = null, attempts = m.attempts + 1,
      lease_until = clock_timestamp() + interval '2 minutes', updated_at = clock_timestamp()
    where id = m.id;
    claimed := claimed || jsonb_build_array(jsonb_build_object('messageId', m.id, 'attemptId', attempt_id,
      'phone', m.recipient_phone, 'kind', m.kind, 'content', m.content));
  end loop;
  return claimed;
end $$;

-- p_outcome: accepted (provider id required), failed (definitive rejection), retry (definitely not
-- sent, e.g. rate limited; requeued with backoff up to three attempts), uncertain.
create function public.complete_parent_message_attempt(p_attempt_id uuid, p_outcome text, p_provider_message_id text,
  p_error_code text, p_error_detail text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.parent_message_attempts; m public.parent_messages;
begin
  if p_outcome is null or p_outcome not in ('accepted', 'failed', 'retry', 'uncertain')
    or (p_outcome = 'accepted') <> (p_provider_message_id is not null) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  select * into a from public.parent_message_attempts where id = p_attempt_id for update;
  if not found or a.outcome <> 'pending' then return; end if;
  select * into strict m from public.parent_messages where id = a.message_id for update;
  update public.parent_message_attempts set completed_at = clock_timestamp(), provider_message_id = p_provider_message_id,
    outcome = case p_outcome when 'retry' then 'failed' else p_outcome end,
    error_code = left(p_error_code, 100), error_detail = left(p_error_detail, 500)
  where id = a.id;
  if m.status <> 'sending' or m.attempts <> a.attempt then return; end if;
  update public.parent_messages set lease_until = null, updated_at = clock_timestamp(),
    status = case
      when p_outcome = 'accepted' then 'accepted'
      when p_outcome = 'uncertain' then 'uncertain'
      when p_outcome = 'retry' and m.attempts < 3 then 'queued'
      else 'failed' end::public.parent_message_status,
    status_reason = case when p_outcome in ('failed', 'retry') then left(p_error_code, 100) end,
    next_attempt_at = case when p_outcome = 'retry' then clock_timestamp() + make_interval(secs => 60 * power(4, m.attempts - 1)) else next_attempt_at end
  where id = m.id;
end $$;

-- One provider status event. Returns false when the event was already processed.
create function public.record_parent_message_status(p_event_key text, p_provider_message_id text, p_attempt_id uuid,
  p_status text, p_error_code text, p_error_detail text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare a public.parent_message_attempts; m public.parent_messages; rank_of jsonb := '{"pending":0,"uncertain":0,"accepted":1,"sent":2,"delivered":3,"read":4,"failed":5}';
begin
  if p_event_key is null or p_status is null or p_status not in ('sent', 'delivered', 'read', 'failed') then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  insert into edra_private.parent_message_webhook_events (event_key) values (p_event_key) on conflict do nothing;
  if not found then return false; end if;
  select * into a from public.parent_message_attempts where provider_message_id = p_provider_message_id for update;
  if not found and p_attempt_id is not null then
    select * into a from public.parent_message_attempts where id = p_attempt_id and (provider_message_id is null or provider_message_id = p_provider_message_id) for update;
  end if;
  if a.id is null then return true; end if;
  -- Statuses only move forward; a failure after delivery is ignored.
  if (rank_of->>p_status)::int <= (rank_of->>a.outcome)::int or (p_status = 'failed' and a.outcome in ('delivered', 'read')) then return true; end if;
  update public.parent_message_attempts set outcome = p_status, provider_message_id = coalesce(provider_message_id, p_provider_message_id),
    completed_at = coalesce(completed_at, clock_timestamp()),
    error_code = case when p_status = 'failed' then left(p_error_code, 100) else error_code end,
    error_detail = case when p_status = 'failed' then left(p_error_detail, 500) else error_detail end
  where id = a.id;
  select * into strict m from public.parent_messages where id = a.message_id for update;
  if m.attempts = a.attempt and m.status not in ('stopped', 'queued') then
    update public.parent_messages set status = p_status::public.parent_message_status, lease_until = null, updated_at = clock_timestamp(),
      status_reason = case when p_status = 'failed' then left(p_error_code, 100) end
    where id = m.id;
  end if;
  return true;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Staff

create function public.get_parent_message_settings(p_academy_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.academy_role_for(p_academy_id) is null then raise exception using errcode = 'P0001', message = 'forbidden'; end if;
  return jsonb_build_object('enabled', coalesce((select enabled from public.parent_message_settings where academy_id = p_academy_id), false),
    'canManage', public.is_academy_manager(p_academy_id),
    'development', exists (select 1 from edra_private.dev_runs r where r.academy_id = p_academy_id));
end $$;

create function public.set_parent_message_settings(p_academy_id uuid, p_enabled boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_academy_manager(p_academy_id) then raise exception using errcode = 'P0001', message = 'forbidden'; end if;
  if p_enabled is null then raise exception using errcode = 'P0001', message = 'validation'; end if;
  insert into public.parent_message_settings (academy_id, enabled, updated_by) values (p_academy_id, p_enabled, auth.uid())
  on conflict (academy_id) do update set enabled = excluded.enabled, updated_at = clock_timestamp(), updated_by = excluded.updated_by;
  return public.get_parent_message_settings(p_academy_id);
end $$;

create function public.get_parent_message_consent(p_academy_id uuid, p_record_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records;
begin
  r := edra_private.staff_report_record(p_academy_id, p_record_id);
  return jsonb_build_object('phone', r.parent_phone, 'optedIn', edra_private.parent_message_recipient(r.id) is not null,
    'optedInAt', (select opted_in_at from public.parent_message_consents where annual_student_record_id = r.id and withdrawn_at is null and phone = r.parent_phone));
end $$;

-- Staff record or withdraw the opt-in of the record's current parent phone. Opt-in applies to events after it.
create function public.set_parent_message_consent(p_academy_id uuid, p_record_id uuid, p_opted_in boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.annual_student_records;
begin
  r := edra_private.staff_report_record(p_academy_id, p_record_id);
  if p_opted_in is null then raise exception using errcode = 'P0001', message = 'validation'; end if;
  perform 1 from public.annual_student_records where id = r.id for update;
  if p_opted_in and edra_private.parent_message_recipient(r.id) is not null then return public.get_parent_message_consent(p_academy_id, r.id); end if;
  if p_opted_in and r.archived_at is not null then raise exception using errcode = 'P0001', message = 'archived_record'; end if;
  update public.parent_message_consents set withdrawn_at = clock_timestamp(), withdrawn_by = auth.uid()
  where annual_student_record_id = r.id and withdrawn_at is null;
  if p_opted_in then
    insert into public.parent_message_consents (academy_id, academic_year_id, annual_student_record_id, phone, opted_in_by)
    values (r.academy_id, r.academic_year_id, r.id, r.parent_phone, auth.uid());
  else
    update public.parent_messages set status = 'stopped', status_reason = 'consent_withdrawn', updated_at = clock_timestamp()
    where annual_student_record_id = r.id and status = 'queued';
  end if;
  return public.get_parent_message_consent(p_academy_id, r.id);
end $$;

-- Message log, newest first. Managers also receive recipients and attempt diagnostics.
create function public.list_parent_messages(p_academy_id uuid, p_record_id uuid, p_before timestamptz, p_before_id uuid, p_limit integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare manager boolean;
begin
  if auth.uid() is null or public.academy_role_for(p_academy_id) is null then raise exception using errcode = 'P0001', message = 'forbidden'; end if;
  if p_limit is null or p_limit not between 1 and 100 then raise exception using errcode = 'P0001', message = 'validation'; end if;
  manager := public.is_academy_manager(p_academy_id);
  return jsonb_build_object('canManage', manager, 'items', coalesce((select jsonb_agg(
      jsonb_build_object('id', m.id, 'recordId', m.annual_student_record_id, 'studentName', r.full_name, 'kind', m.kind,
        'title', m.content->>'title', 'eventAt', m.event_at, 'createdAt', m.created_at, 'updatedAt', m.updated_at,
        'status', m.status, 'retryable', manager and m.status = 'failed' and m.attempts < 5)
      || case when manager then jsonb_build_object('recipient', m.recipient_phone, 'reason', m.status_reason,
        'attempts', (select coalesce(jsonb_agg(jsonb_build_object('attempt', a.attempt, 'recipient', a.recipient_phone,
            'requestedAt', a.requested_at, 'completedAt', a.completed_at, 'outcome', a.outcome,
            'errorCode', a.error_code, 'errorDetail', a.error_detail) order by a.attempt), '[]'::jsonb)
          from public.parent_message_attempts a where a.message_id = m.id)) else '{}'::jsonb end
      order by m.created_at desc, m.id desc), '[]'::jsonb)
    from (select * from public.parent_messages x
      where x.academy_id = p_academy_id and (p_record_id is null or x.annual_student_record_id = p_record_id)
        and (p_before is null or (x.created_at, x.id) < (p_before, p_before_id))
      order by x.created_at desc, x.id desc limit p_limit) m
    join public.annual_student_records r on r.id = m.annual_student_record_id));
end $$;

create function public.retry_parent_message(p_academy_id uuid, p_message_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_academy_manager(p_academy_id) then raise exception using errcode = 'P0001', message = 'forbidden'; end if;
  update public.parent_messages set status = 'queued', status_reason = null, next_attempt_at = clock_timestamp(), updated_at = clock_timestamp()
  where id = p_message_id and academy_id = p_academy_id and status = 'failed' and attempts < 5;
  return found;
end $$;

revoke all on function edra_private.reject_parent_message_delete(), edra_private.parent_messages_blocked(uuid),
  edra_private.parent_message_recipient(uuid),
  edra_private.enqueue_parent_message(uuid, public.parent_message_kind, text, uuid, timestamptz, jsonb),
  edra_private.parent_attendance_effect(), edra_private.parent_assignment_effect(), edra_private.parent_exam_effect(),
  edra_private.parent_replacement(), edra_private.parent_messages_session_archived(), edra_private.parent_messages_phone_changed()
  from public, anon, authenticated, service_role;
revoke all on function public.claim_parent_messages(integer, text[]), public.complete_parent_message_attempt(uuid, text, text, text, text),
  public.record_parent_message_status(text, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.claim_parent_messages(integer, text[]), public.complete_parent_message_attempt(uuid, text, text, text, text),
  public.record_parent_message_status(text, text, uuid, text, text, text) to service_role;
revoke all on function public.get_parent_message_settings(uuid), public.set_parent_message_settings(uuid, boolean),
  public.get_parent_message_consent(uuid, uuid), public.set_parent_message_consent(uuid, uuid, boolean),
  public.list_parent_messages(uuid, uuid, timestamptz, uuid, integer), public.retry_parent_message(uuid, uuid) from public, anon;
grant execute on function public.get_parent_message_settings(uuid), public.set_parent_message_settings(uuid, boolean),
  public.get_parent_message_consent(uuid, uuid), public.set_parent_message_consent(uuid, uuid, boolean),
  public.list_parent_messages(uuid, uuid, timestamptz, uuid, integer), public.retry_parent_message(uuid, uuid) to authenticated;

commit;
