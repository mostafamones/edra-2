-- Parent WhatsApp senders (owner decision, 2026-12-28).
--
-- * An academy sends parent updates from Edra's sender (default) or connects its own WhatsApp Cloud
--   API account. Own-account credentials (access token, app secret) and the generated webhook verify
--   token are Supabase Vault secrets; tables hold only their ids, and no API role reads them. Owners
--   and Head Admins connect, change and remove the account; Admins see its status.
-- * Every update type has a wording choice from Edra's template library (Arabic and English, one
--   template name per option with both languages). Edra's sender sends the chosen library template.
--   An own account either uses Direct Send (plain utility text rendered from the chosen wording; Meta
--   offers no API that reports eligibility, so the academy sets it and a rejection turns it off) or
--   the academy's own approved template chosen per update type.
-- * Problems are attributed where they belong: connection errors pause the own sender, template
--   errors flag that update type, a Direct Send rejection turns Direct Send off. The message waits
--   (queued) instead of failing, and is not claimed until the problem is resolved.
-- * Status webhooks for own senders arrive on a per-academy URL signed with that academy's app
--   secret, and only resolve attempts that academy's own sender made.

begin;

create extension if not exists supabase_vault with schema vault;

create table public.parent_message_senders (
  academy_id uuid primary key references public.academies (id) on delete cascade,
  provider text not null default 'edra' check (provider in ('edra', 'own')),
  language text not null default 'ar' check (language in ('ar', 'en')),
  phone_number_id text check (phone_number_id ~ '^[0-9]{1,30}$'),
  business_account_id text check (business_account_id ~ '^[0-9]{1,30}$'),
  display_phone text check (char_length(display_phone) <= 40),
  verified_name text check (char_length(verified_name) <= 200),
  quality_rating text check (char_length(quality_rating) <= 40),
  token_expires_at timestamptz,
  token_secret_id uuid,
  app_secret_id uuid,
  verify_token_secret_id uuid,
  webhook_key text unique check (webhook_key ~ '^[0-9a-f]{64}$'),
  direct_send boolean not null default false,
  direct_send_rejected_at timestamptz,
  health text not null default 'ok' check (health in ('ok', 'paused')),
  health_code text check (char_length(health_code) <= 100),
  health_detail text check (char_length(health_detail) <= 500),
  checked_at timestamptz,
  webhook_received_at timestamptz,
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid references public.profiles (id),
  constraint parent_message_senders_connected check (
    (phone_number_id is null) = (token_secret_id is null)
    and (phone_number_id is null) = (business_account_id is null)
    and (phone_number_id is null) = (app_secret_id is null)
    and (phone_number_id is null) = (verify_token_secret_id is null)
    and (phone_number_id is null) = (webhook_key is null)),
  constraint parent_message_senders_own_connected check (provider = 'edra' or phone_number_id is not null)
);
create unique index parent_message_senders_phone on public.parent_message_senders (phone_number_id) where phone_number_id is not null;

create table public.parent_message_template_choices (
  academy_id uuid not null references public.academies (id) on delete cascade,
  kind public.parent_message_kind not null,
  edra_option smallint not null default 1 check (edra_option between 1 and 10),
  own_name text check (own_name is null or (length(own_name) between 1 and 512 and own_name ~ '^[a-z0-9_]+$')),
  own_language text check (own_language ~ '^[a-z]{2,3}(_[A-Z]{2})?$'),
  -- approved: usable; problem: a send or check found it unusable (own_problem says why).
  own_status text check (own_status in ('approved', 'problem')),
  own_problem text check (char_length(own_problem) <= 100),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (academy_id, kind),
  constraint parent_message_template_choices_own check ((own_name is null) = (own_language is null) and (own_name is null) = (own_status is null))
);

-- The sender an attempt used, so own-account webhooks resolve only their own attempts.
alter table public.parent_message_attempts add column sender text not null default 'edra' check (sender in ('edra', 'own'));

alter table public.parent_message_senders enable row level security;
alter table public.parent_message_template_choices enable row level security;
revoke all on public.parent_message_senders, public.parent_message_template_choices from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Helpers

create function edra_private.parent_sender_editor(p_academy_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and public.academy_role_for(p_academy_id) in ('owner', 'head_admin');
$$;

create function edra_private.put_secret(p_id uuid, p_value text) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if p_id is null then return vault.create_secret(p_value); end if;
  perform vault.update_secret(p_id, p_value);
  return p_id;
end $$;

create function edra_private.read_secret(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where id = p_id;
$$;

create function edra_private.drop_secrets(p_ids uuid[]) returns void
language sql security definer set search_path = '' as $$
  delete from vault.secrets where id = any (p_ids);
$$;

-- Whether a queued message of this kind can be sent from the academy's own account now.
create function edra_private.parent_own_sender_ready(p_academy_id uuid, p_kind public.parent_message_kind) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.parent_message_senders s where s.academy_id = p_academy_id and s.provider = 'own' and s.health = 'ok'
    and (s.direct_send or exists (select 1 from public.parent_message_template_choices c
      where c.academy_id = p_academy_id and c.kind = p_kind and c.own_status = 'approved')));
$$;

-- ---------------------------------------------------------------------------------------------
-- Dispatch (service role)

drop function public.claim_parent_messages(integer, text[]);

-- Leases due messages. Edra-sender messages are claimed only when p_edra (Edra's sender is
-- configured), restricted to p_allowed_phones in test mode. Own-account messages are claimed while
-- that account can send the kind; otherwise they stay queued. Returns
-- [{messageId, attemptId, academyId, sender, phone, kind, content}].
create function public.claim_parent_messages(p_limit integer, p_allowed_phones text[] default null, p_edra boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.parent_messages; sender text; reason text; attempt_id uuid; claimed jsonb := '[]'::jsonb;
begin
  if p_limit is null or p_limit not between 1 and 100 or p_edra is null then raise exception using errcode = 'P0001', message = 'validation'; end if;

  -- A request whose lease expired may have reached the provider.
  with expired as (
    update public.parent_messages set status = 'uncertain', status_reason = 'lease_expired', lease_until = null, updated_at = clock_timestamp()
    where status = 'sending' and lease_until < clock_timestamp() returning id, attempts
  )
  update public.parent_message_attempts a set outcome = 'uncertain', completed_at = clock_timestamp()
  from expired e where a.message_id = e.id and a.attempt = e.attempts and a.outcome = 'pending';

  for m in
    select pm.* from public.parent_messages pm
    left join public.parent_message_senders s on s.academy_id = pm.academy_id
    where pm.status = 'queued' and pm.next_attempt_at <= clock_timestamp()
      and case when s.provider = 'own' then edra_private.parent_own_sender_ready(pm.academy_id, pm.kind)
        else p_edra and (p_allowed_phones is null or pm.recipient_phone = any (p_allowed_phones)) end
    order by pm.next_attempt_at, pm.id limit p_limit for update of pm skip locked
  loop
    reason := case
      when edra_private.parent_messages_blocked(m.academy_id) then 'disabled'
      when public.dev_delivery_blocked(null, m.recipient_phone) then 'development'
      when m.session_id is not null and exists (select 1 from public.sessions s where s.id = m.session_id and s.archived_at is not null) then 'session_archived'
      when edra_private.parent_message_recipient(m.annual_student_record_id) is distinct from m.recipient_phone then 'number_changed'
    end;
    if reason is not null then
      update public.parent_messages set status = 'stopped', status_reason = reason, updated_at = clock_timestamp() where id = m.id;
      continue;
    end if;
    sender := coalesce((select provider from public.parent_message_senders where academy_id = m.academy_id), 'edra');
    insert into public.parent_message_attempts (message_id, attempt, recipient_phone, sender)
    values (m.id, m.attempts + 1, m.recipient_phone, sender) returning id into attempt_id;
    update public.parent_messages set status = 'sending', status_reason = null, attempts = m.attempts + 1,
      lease_until = clock_timestamp() + interval '2 minutes', updated_at = clock_timestamp()
    where id = m.id;
    claimed := claimed || jsonb_build_array(jsonb_build_object('messageId', m.id, 'attemptId', attempt_id, 'academyId', m.academy_id,
      'sender', sender, 'phone', m.recipient_phone, 'kind', m.kind, 'content', m.content));
  end loop;
  return claimed;
end $$;

-- Sending configuration for claimed academies, including decrypted own-account access tokens.
-- Service role only; the Worker uses it for the send and never stores or logs it.
create function public.parent_message_senders_for(p_academy_ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'academyId', a.id,
    'provider', coalesce(s.provider, 'edra'),
    'language', coalesce(s.language, 'ar'),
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

drop function public.complete_parent_message_attempt(uuid, text, text, text, text);

-- p_outcome: accepted (provider id required), failed (definitive rejection), retry (definitely not
-- sent, e.g. rate limited; requeued with backoff up to three attempts), uncertain.
-- p_block (failed own-account sends only): connection pauses the sender, template flags the kind's
-- own template, direct_send turns Direct Send off. The message is requeued to wait for the fix
-- (failed after ten attempts) instead of failing.
create function public.complete_parent_message_attempt(p_attempt_id uuid, p_outcome text, p_provider_message_id text,
  p_error_code text, p_error_detail text, p_block text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.parent_message_attempts; m public.parent_messages; blocked boolean;
begin
  if p_outcome is null or p_outcome not in ('accepted', 'failed', 'retry', 'uncertain')
    or (p_outcome = 'accepted') <> (p_provider_message_id is not null)
    or (p_block is not null and (p_block not in ('connection', 'template', 'direct_send') or p_outcome <> 'failed')) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  select * into a from public.parent_message_attempts where id = p_attempt_id for update;
  if not found or a.outcome <> 'pending' then return; end if;
  select * into strict m from public.parent_messages where id = a.message_id for update;
  blocked := p_block is not null and a.sender = 'own';
  update public.parent_message_attempts set completed_at = clock_timestamp(), provider_message_id = p_provider_message_id,
    outcome = case p_outcome when 'retry' then 'failed' else p_outcome end,
    error_code = left(p_error_code, 100), error_detail = left(p_error_detail, 500)
  where id = a.id;
  if blocked then
    if p_block = 'connection' then
      update public.parent_message_senders set health = 'paused', health_code = left(p_error_code, 100), health_detail = left(p_error_detail, 500),
        checked_at = clock_timestamp() where academy_id = m.academy_id and provider = 'own';
    elsif p_block = 'template' then
      update public.parent_message_template_choices set own_status = 'problem', own_problem = left(p_error_code, 100), updated_at = clock_timestamp()
      where academy_id = m.academy_id and kind = m.kind and own_status is not null;
    else
      update public.parent_message_senders set direct_send = false, direct_send_rejected_at = clock_timestamp()
      where academy_id = m.academy_id and provider = 'own';
    end if;
  end if;
  if m.status <> 'sending' or m.attempts <> a.attempt then return; end if;
  update public.parent_messages set lease_until = null, updated_at = clock_timestamp(),
    status = case
      when p_outcome = 'accepted' then 'accepted'
      when p_outcome = 'uncertain' then 'uncertain'
      when blocked and m.attempts < 10 then 'queued'
      when p_outcome = 'retry' and m.attempts < 3 then 'queued'
      else 'failed' end::public.parent_message_status,
    status_reason = case when p_outcome in ('failed', 'retry') then left(p_error_code, 100) end,
    next_attempt_at = case when p_outcome = 'retry' then clock_timestamp() + make_interval(secs => 60 * power(4, m.attempts - 1)) else next_attempt_at end
  where id = m.id;
end $$;

drop function public.record_parent_message_status(text, text, uuid, text, text, text);

-- One provider status event. Returns false when the event was already processed. p_academy_id
-- (own-account webhooks) restricts matching to that academy's own-sender attempts.
create function public.record_parent_message_status(p_event_key text, p_provider_message_id text, p_attempt_id uuid,
  p_status text, p_error_code text, p_error_detail text, p_academy_id uuid default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare a public.parent_message_attempts; m public.parent_messages; rank_of jsonb := '{"pending":0,"uncertain":0,"accepted":1,"sent":2,"delivered":3,"read":4,"failed":5}';
begin
  if p_event_key is null or p_status is null or p_status not in ('sent', 'delivered', 'read', 'failed') then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  insert into edra_private.parent_message_webhook_events (event_key) values (p_event_key) on conflict do nothing;
  if not found then return false; end if;
  select x.* into a from public.parent_message_attempts x where x.provider_message_id = p_provider_message_id
    and (p_academy_id is null or (x.sender = 'own' and exists (select 1 from public.parent_messages y where y.id = x.message_id and y.academy_id = p_academy_id)))
    for update of x;
  if not found and p_attempt_id is not null then
    select x.* into a from public.parent_message_attempts x where x.id = p_attempt_id
      and (x.provider_message_id is null or x.provider_message_id = p_provider_message_id)
      and (p_academy_id is null or (x.sender = 'own' and exists (select 1 from public.parent_messages y where y.id = x.message_id and y.academy_id = p_academy_id)))
      for update of x;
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

-- The academy whose own-account webhook URL carries this key, with its app secret and verify token.
create function public.parent_message_webhook_sender(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('academyId', s.academy_id, 'appSecret', edra_private.read_secret(s.app_secret_id),
    'verifyToken', edra_private.read_secret(s.verify_token_secret_id))
  from public.parent_message_senders s where s.webhook_key = p_key and p_key ~ '^[0-9a-f]{64}$';
$$;

create function public.record_parent_message_webhook(p_academy_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.parent_message_senders set webhook_received_at = clock_timestamp() where academy_id = p_academy_id;
$$;

-- A template status change reported by Meta for an academy's own account.
create function public.record_parent_template_status(p_academy_id uuid, p_name text, p_language text, p_usable boolean, p_problem text) returns void
language sql security definer set search_path = '' as $$
  update public.parent_message_template_choices set updated_at = clock_timestamp(),
    own_status = case when p_usable then 'approved' else 'problem' end, own_problem = case when p_usable then null else left(p_problem, 100) end
  where academy_id = p_academy_id and own_name = p_name and own_language = p_language;
$$;

-- Result of a scheduled or manual connection check of an own account.
create function public.record_parent_sender_check(p_academy_id uuid, p_ok boolean, p_code text, p_detail text,
  p_display_phone text, p_verified_name text, p_quality text) returns void
language sql security definer set search_path = '' as $$
  update public.parent_message_senders set checked_at = clock_timestamp(),
    health = case when p_ok then 'ok' else 'paused' end,
    health_code = case when p_ok then null else left(p_code, 100) end,
    health_detail = case when p_ok then null else left(p_detail, 500) end,
    display_phone = coalesce(left(p_display_phone, 40), display_phone), verified_name = coalesce(left(p_verified_name, 200), verified_name),
    quality_rating = coalesce(left(p_quality, 40), quality_rating)
  where academy_id = p_academy_id and phone_number_id is not null;
$$;

-- Own accounts due a connection check: daily, or hourly while paused.
create function public.parent_senders_due_check(p_limit integer) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(academy_id), '{}') from (select academy_id from public.parent_message_senders
    where phone_number_id is not null and (checked_at is null
      or checked_at < clock_timestamp() - case when health = 'paused' then interval '1 hour' else interval '1 day' end)
    order by checked_at nulls first limit least(greatest(p_limit, 1), 50)) due;
$$;

-- ---------------------------------------------------------------------------------------------
-- Staff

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
    'language', coalesce(s.language, 'ar'),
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

-- Connect or update the academy's own account after the server verified the credentials with Meta.
-- Null token or app secret keeps the stored secret. Switches the academy to its own sender.
create function public.connect_parent_message_sender(p_academy_id uuid, p_phone_number_id text, p_business_account_id text,
  p_access_token text, p_app_secret text, p_token_expires_at timestamptz, p_display_phone text, p_verified_name text, p_quality text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.parent_message_senders;
begin
  if not edra_private.parent_sender_editor(p_academy_id) then raise exception using errcode = 'P0001', message = 'forbidden'; end if;
  if coalesce(p_phone_number_id !~ '^[0-9]{1,30}$', true) or coalesce(p_business_account_id !~ '^[0-9]{1,30}$', true)
    or coalesce(char_length(p_access_token) not between 1 and 4096, false) or coalesce(char_length(p_app_secret) not between 1 and 200, false) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  insert into public.parent_message_senders (academy_id, updated_by) values (p_academy_id, auth.uid()) on conflict (academy_id) do nothing;
  select * into strict s from public.parent_message_senders where academy_id = p_academy_id for update;
  if (s.token_secret_id is null and p_access_token is null) or (s.app_secret_id is null and p_app_secret is null) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  if exists (select 1 from public.parent_message_senders x where x.phone_number_id = p_phone_number_id and x.academy_id <> p_academy_id) then
    raise exception using errcode = 'P0001', message = 'phone_in_use';
  end if;
  update public.parent_message_senders set
    provider = 'own',
    phone_number_id = p_phone_number_id, business_account_id = p_business_account_id,
    token_secret_id = case when p_access_token is null then token_secret_id else edra_private.put_secret(token_secret_id, p_access_token) end,
    token_expires_at = case when p_access_token is null then token_expires_at else p_token_expires_at end,
    app_secret_id = case when p_app_secret is null then app_secret_id else edra_private.put_secret(app_secret_id, p_app_secret) end,
    verify_token_secret_id = coalesce(verify_token_secret_id, vault.create_secret(replace(gen_random_uuid()::text, '-', ''))),
    webhook_key = coalesce(webhook_key, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
    display_phone = left(p_display_phone, 40), verified_name = left(p_verified_name, 200), quality_rating = left(p_quality, 40),
    -- A different number or account has its own templates and Direct Send eligibility.
    direct_send = case when phone_number_id is distinct from p_phone_number_id then false else direct_send end,
    direct_send_rejected_at = case when phone_number_id is distinct from p_phone_number_id then null else direct_send_rejected_at end,
    health = 'ok', health_code = null, health_detail = null, checked_at = clock_timestamp(),
    updated_at = clock_timestamp(), updated_by = auth.uid()
  where academy_id = p_academy_id;
  if s.business_account_id is distinct from p_business_account_id then
    update public.parent_message_template_choices set own_name = null, own_language = null, own_status = null, own_problem = null
    where academy_id = p_academy_id;
  end if;
  return public.get_parent_message_settings(p_academy_id);
end $$;

-- Remove the own account: its secrets are deleted and the academy returns to Edra's sender.
create function public.disconnect_parent_message_sender(p_academy_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.parent_message_senders;
begin
  if not edra_private.parent_sender_editor(p_academy_id) then raise exception using errcode = 'P0001', message = 'forbidden'; end if;
  select * into s from public.parent_message_senders where academy_id = p_academy_id for update;
  if found and s.phone_number_id is not null then
    update public.parent_message_senders set provider = 'edra', phone_number_id = null, business_account_id = null, display_phone = null,
      verified_name = null, quality_rating = null, token_expires_at = null, token_secret_id = null, app_secret_id = null,
      verify_token_secret_id = null, webhook_key = null, direct_send = false, direct_send_rejected_at = null,
      health = 'ok', health_code = null, health_detail = null, checked_at = null, webhook_received_at = null,
      updated_at = clock_timestamp(), updated_by = auth.uid()
    where academy_id = p_academy_id;
    perform edra_private.drop_secrets(array[s.token_secret_id, s.app_secret_id, s.verify_token_secret_id]);
    update public.parent_message_template_choices set own_name = null, own_language = null, own_status = null, own_problem = null
    where academy_id = p_academy_id;
  end if;
  return public.get_parent_message_settings(p_academy_id);
end $$;

-- Sender, message language and Direct Send. Null leaves a value unchanged.
create function public.set_parent_message_sender(p_academy_id uuid, p_provider text, p_language text, p_direct_send boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.parent_message_senders;
begin
  if not edra_private.parent_sender_editor(p_academy_id) then raise exception using errcode = 'P0001', message = 'forbidden'; end if;
  if (p_provider is not null and p_provider not in ('edra', 'own')) or (p_language is not null and p_language not in ('ar', 'en')) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  insert into public.parent_message_senders (academy_id, updated_by) values (p_academy_id, auth.uid()) on conflict (academy_id) do nothing;
  select * into strict s from public.parent_message_senders where academy_id = p_academy_id for update;
  if (coalesce(p_provider, s.provider) = 'own' or p_direct_send) and s.phone_number_id is null then
    raise exception using errcode = 'P0001', message = 'not_connected';
  end if;
  update public.parent_message_senders set provider = coalesce(p_provider, provider), language = coalesce(p_language, language),
    direct_send = coalesce(p_direct_send, direct_send),
    direct_send_rejected_at = case when p_direct_send then null else direct_send_rejected_at end,
    updated_at = clock_timestamp(), updated_by = auth.uid()
  where academy_id = p_academy_id;
  return public.get_parent_message_settings(p_academy_id);
end $$;

-- One update type's wording (Edra library option) or own approved template, checked by the server
-- against the academy's account before saving.
create function public.set_parent_message_template(p_academy_id uuid, p_kind public.parent_message_kind, p_edra_option smallint,
  p_own_name text, p_own_language text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not edra_private.parent_sender_editor(p_academy_id) then raise exception using errcode = 'P0001', message = 'forbidden'; end if;
  if p_kind is null or (p_edra_option is not null and p_edra_option not between 1 and 10)
    or (p_own_name is null) <> (p_own_language is null)
    or (p_own_name is not null and (length(p_own_name) not between 1 and 512 or p_own_name !~ '^[a-z0-9_]+$'
      or p_own_language !~ '^[a-z]{2,3}(_[A-Z]{2})?$')) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  if p_own_name is not null and not exists (select 1 from public.parent_message_senders where academy_id = p_academy_id and phone_number_id is not null) then
    raise exception using errcode = 'P0001', message = 'not_connected';
  end if;
  insert into public.parent_message_template_choices as c (academy_id, kind, edra_option, own_name, own_language, own_status)
  values (p_academy_id, p_kind, coalesce(p_edra_option, 1), p_own_name, p_own_language, case when p_own_name is not null then 'approved' end)
  on conflict (academy_id, kind) do update set
    edra_option = coalesce(p_edra_option, c.edra_option),
    own_name = case when p_own_name is not null then p_own_name else c.own_name end,
    own_language = case when p_own_name is not null then p_own_language else c.own_language end,
    own_status = case when p_own_name is not null then 'approved' else c.own_status end,
    own_problem = case when p_own_name is not null then null else c.own_problem end,
    updated_at = clock_timestamp();
  return public.get_parent_message_settings(p_academy_id);
end $$;

revoke all on function edra_private.parent_sender_editor(uuid), edra_private.put_secret(uuid, text), edra_private.read_secret(uuid),
  edra_private.drop_secrets(uuid[]), edra_private.parent_own_sender_ready(uuid, public.parent_message_kind)
  from public, anon, authenticated, service_role;
revoke all on function public.claim_parent_messages(integer, text[], boolean), public.parent_message_senders_for(uuid[]),
  public.complete_parent_message_attempt(uuid, text, text, text, text, text),
  public.record_parent_message_status(text, text, uuid, text, text, text, uuid), public.parent_message_webhook_sender(text),
  public.record_parent_message_webhook(uuid), public.record_parent_template_status(uuid, text, text, boolean, text),
  public.record_parent_sender_check(uuid, boolean, text, text, text, text, text), public.parent_senders_due_check(integer)
  from public, anon, authenticated;
grant execute on function public.claim_parent_messages(integer, text[], boolean), public.parent_message_senders_for(uuid[]),
  public.complete_parent_message_attempt(uuid, text, text, text, text, text),
  public.record_parent_message_status(text, text, uuid, text, text, text, uuid), public.parent_message_webhook_sender(text),
  public.record_parent_message_webhook(uuid), public.record_parent_template_status(uuid, text, text, boolean, text),
  public.record_parent_sender_check(uuid, boolean, text, text, text, text, text), public.parent_senders_due_check(integer)
  to service_role;
revoke all on function public.connect_parent_message_sender(uuid, text, text, text, text, timestamptz, text, text, text),
  public.disconnect_parent_message_sender(uuid), public.set_parent_message_sender(uuid, text, text, boolean),
  public.set_parent_message_template(uuid, public.parent_message_kind, smallint, text, text) from public, anon;
grant execute on function public.connect_parent_message_sender(uuid, text, text, text, text, timestamptz, text, text, text),
  public.disconnect_parent_message_sender(uuid), public.set_parent_message_sender(uuid, text, text, boolean),
  public.set_parent_message_template(uuid, public.parent_message_kind, smallint, text, text) to authenticated;

commit;
