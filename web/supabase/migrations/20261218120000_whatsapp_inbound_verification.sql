-- Inbound WhatsApp verification (src/modules/verification/README.md).
--
-- A person proves they control a WhatsApp number by sending Edra a short-lived, single-use challenge
-- from that number through a wa.me link with the message prefilled. Nothing is sent by Edra, so no
-- outbound authentication template is needed. Two purposes:
--   account_signup: inbound-first registration. No Auth account exists yet. The challenge is bound to
--                   one registration attempt through a browser-held claim secret; after the phone's
--                   message verifies it, only that claim holder can complete it, once, with the
--                   password they choose. Proof for one registration never activates another
--                   person's account or password.
--   parent_phone:   a signed-in student in setup shares a link; the parent sends it from the number the
--                   student entered, which becomes that student's verified parent contact.
--
-- Only hashes are stored: the challenge token (sent in the WhatsApp message), the browser claim secret
-- and the requester (client address) used for anonymous rate limits. The trusted web server opens and
-- completes challenges and the signed webhook consumes them; everything here runs as service_role.
-- Consumption is atomic and idempotent per provider message id: a redelivered message returns its
-- first outcome without side effects. The webhook has already checked the signature and the receiving
-- phone number id; these functions check purpose, sender, expiry, attempts and binding.

begin;

create table public.whatsapp_verification_challenges (
  id uuid primary key default gen_random_uuid(),
  purpose text not null check (purpose in ('account_signup', 'parent_phone')),
  -- The student for parent links; null for signup (no account exists until completion).
  user_id uuid references auth.users (id) on delete cascade,
  phone text not null check (phone ~ '^\+201[0125][0-9]{8}$'),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  claim_hash text check (claim_hash ~ '^[0-9a-f]{64}$'),
  requester_hash text check (requester_hash ~ '^[0-9a-f]{64}$'),
  full_name text check (char_length(full_name) between 1 and 120),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- Messages carrying this challenge from a different number.
  attempts smallint not null default 0 check (attempts between 0 and 5),
  consumed_at timestamptz,
  consumed_message_id text,
  superseded_at timestamptz,
  -- Signup only: the claim holder used the verified challenge (single use).
  completed_at timestamptz,
  constraint whatsapp_challenge_signup_shape check (purpose <> 'account_signup' or
    (user_id is null and claim_hash is not null and requester_hash is not null and full_name is not null)),
  constraint whatsapp_challenge_parent_shape check (purpose <> 'parent_phone' or
    (user_id is not null and claim_hash is null and requester_hash is null and full_name is null and completed_at is null)),
  constraint whatsapp_challenge_expiry check (expires_at > created_at),
  constraint whatsapp_challenge_consumed_by check ((consumed_at is null) = (consumed_message_id is null)),
  constraint whatsapp_challenge_completed_after_consumed check (completed_at is null or consumed_at is not null)
);

create index whatsapp_verification_challenges_user
on public.whatsapp_verification_challenges (user_id, purpose, created_at desc) where user_id is not null;
create index whatsapp_verification_challenges_phone
on public.whatsapp_verification_challenges (phone, purpose, created_at desc);
create index whatsapp_verification_challenges_requester
on public.whatsapp_verification_challenges (requester_hash, created_at desc) where requester_hash is not null;

-- One row per processed provider message id that carried a challenge: deduplication and sender limits.
create table public.whatsapp_inbound_messages (
  message_id text primary key check (length(message_id) between 1 and 200),
  sender text not null check (sender ~ '^[1-9][0-9]{7,14}$'),
  received_at timestamptz not null default now(),
  outcome text not null,
  challenge_id uuid references public.whatsapp_verification_challenges (id) on delete set null
);

create index whatsapp_inbound_messages_sender on public.whatsapp_inbound_messages (sender, received_at desc);
create index whatsapp_inbound_messages_received on public.whatsapp_inbound_messages (received_at);

alter table public.whatsapp_verification_challenges enable row level security;
alter table public.whatsapp_inbound_messages enable row level security;
revoke all on public.whatsapp_verification_challenges from public, anon, authenticated;
revoke all on public.whatsapp_inbound_messages from public, anon, authenticated;

-- Opens a parent challenge after the purpose-specific checks: 30 second cooldown, five per hour per
-- student, ten minute expiry. A new link supersedes the student's earlier open one.
create function edra_private.open_whatsapp_challenge(
  p_purpose text, p_user_id uuid, p_phone text, p_token_hash text, p_claim_hash text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  latest timestamptz;
  recent integer;
  created public.whatsapp_verification_challenges%rowtype;
begin
  select max(created_at), count(*) filter (where created_at > now() - interval '1 hour')
  into latest, recent
  from public.whatsapp_verification_challenges
  where user_id = p_user_id and purpose = p_purpose;

  if latest > now() - interval '30 seconds' then
    return jsonb_build_object('status', 'cooldown', 'retryAt', latest + interval '30 seconds');
  end if;
  if recent >= 5 then return jsonb_build_object('status', 'rate_limited'); end if;

  update public.whatsapp_verification_challenges
  set superseded_at = now()
  where user_id = p_user_id and purpose = p_purpose and consumed_at is null and superseded_at is null;

  insert into public.whatsapp_verification_challenges (purpose, user_id, phone, token_hash, claim_hash, expires_at)
  values (p_purpose, p_user_id, p_phone, p_token_hash, p_claim_hash, now() + interval '10 minutes')
  returning * into created;

  return jsonb_build_object('status', 'started', 'id', created.id, 'phone', created.phone,
    'expiresAt', created.expires_at, 'retryAt', created.created_at + interval '30 seconds');
end;
$$;

-- Signup: opens a registration challenge. It does not look at Auth accounts (no enumeration before the
-- phone is proven) and never supersedes or rate-limits another requester's challenge for the same
-- phone beyond a coarse per-phone ceiling. Limits: 15 second cooldown and ten per hour per requester,
-- thirty per hour per phone. Ten minute expiry.
create function public.start_signup_whatsapp_verification(
  p_phone text, p_full_name text, p_token_hash text, p_claim_hash text, p_requester_hash text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  latest timestamptz;
  recent integer;
  created public.whatsapp_verification_challenges%rowtype;
  v_name text := pg_catalog.btrim(coalesce(p_full_name, ''));
begin
  if p_phone is null or p_phone !~ '^\+201[0125][0-9]{8}$'
    or char_length(v_name) not between 1 and 120
    or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
    or p_claim_hash is null or p_claim_hash !~ '^[0-9a-f]{64}$'
    or p_requester_hash is null or p_requester_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('status', 'invalid');
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('whatsapp-signup-requester:' || p_requester_hash, 0));

  select max(created_at), count(*) filter (where created_at > now() - interval '1 hour')
  into latest, recent
  from public.whatsapp_verification_challenges
  where requester_hash = p_requester_hash and purpose = 'account_signup';
  if latest > now() - interval '15 seconds' then
    return jsonb_build_object('status', 'cooldown', 'retryAt', latest + interval '15 seconds');
  end if;
  if recent >= 10 then return jsonb_build_object('status', 'rate_limited'); end if;
  if (select count(*) from public.whatsapp_verification_challenges
      where phone = p_phone and purpose = 'account_signup' and created_at > now() - interval '1 hour') >= 30 then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  -- Opportunistic retention of abandoned signup challenges.
  delete from public.whatsapp_verification_challenges
  where id in (select id from public.whatsapp_verification_challenges
    where purpose = 'account_signup' and consumed_at is null and created_at < now() - interval '2 days' limit 100);

  insert into public.whatsapp_verification_challenges
    (purpose, phone, token_hash, claim_hash, requester_hash, full_name, expires_at)
  values ('account_signup', p_phone, p_token_hash, p_claim_hash, p_requester_hash, v_name, now() + interval '10 minutes')
  returning * into created;

  return jsonb_build_object('status', 'started', 'id', created.id, 'phone', created.phone,
    'expiresAt', created.expires_at, 'retryAt', created.created_at + interval '15 seconds');
end;
$$;

-- Student setup: the caller (already authenticated by the web server) has a confirmed account phone,
-- has not finished setup, and the parent number differs from their own.
create function public.start_parent_whatsapp_verification(p_user_id uuid, p_phone text, p_token_hash text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  account_phone text;
begin
  if p_user_id is null or p_phone is null or p_phone !~ '^\+201[0125][0-9]{8}$'
    or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('status', 'invalid');
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('whatsapp-challenge:parent_phone:' || p_user_id::text, 0));

  select nullif(u.phone, '') into account_phone from auth.users u
  where u.id = p_user_id and u.phone_confirmed_at is not null;
  if account_phone is null then return jsonb_build_object('status', 'account_phone_unverified'); end if;
  if account_phone = edra_private.digits(p_phone) then return jsonb_build_object('status', 'same_phone'); end if;
  if exists (select 1 from public.student_profiles where user_id = p_user_id and level_id is not null) then
    return jsonb_build_object('status', 'already_complete');
  end if;

  return edra_private.open_whatsapp_challenge('parent_phone', p_user_id, p_phone, p_token_hash, null);
end;
$$;

create function edra_private.whatsapp_challenge_state(c public.whatsapp_verification_challenges)
returns text language sql stable set search_path = '' as $$
  select case
    when c.completed_at is not null then 'completed'
    when c.superseded_at is not null then 'superseded'
    when c.consumed_at is not null then 'verified'
    when c.attempts >= 5 then 'locked'
    when c.expires_at <= now() then 'expired'
    else 'pending' end;
$$;

-- Signup status, readable only with the challenge's claim secret. It never yields a session or an
-- account; completion is a separate, claim-gated, single-use step.
create function public.signup_whatsapp_verification_status(p_id uuid, p_claim_hash text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.whatsapp_verification_challenges%rowtype;
begin
  select * into c from public.whatsapp_verification_challenges
  where id = p_id and purpose = 'account_signup' and claim_hash = p_claim_hash;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  return jsonb_build_object('status', edra_private.whatsapp_challenge_state(c), 'expiresAt', c.expires_at);
end;
$$;

-- Signup completion, step one (the web server then creates or updates the Auth account with the
-- claim holder's password through the Auth admin API). Under a per-phone lock:
--   * only the claim holder of a verified, unsuperseded, uncompleted challenge verified within the
--     last 30 minutes may proceed, and only once (completed_at);
--   * a confirmed account for the phone is never touched: 'already_registered';
--   * an unconfirmed account (an abandoned code signup, or a pre-registration by someone who never
--     proved the phone) that never signed in and has no email is taken over: its sessions are revoked
--     and its profile name replaced here, its password and metadata by the server: 'replace';
--   * any other unconfirmed account is left alone: 'conflict';
--   * otherwise the server creates the account: 'create'.
create function public.claim_signup_whatsapp_verification(p_id uuid, p_claim_hash text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_phone text;
  c public.whatsapp_verification_challenges%rowtype;
  existing auth.users%rowtype;
  has_existing boolean;
begin
  if p_id is null or p_claim_hash is null or p_claim_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('status', 'not_found');
  end if;
  select phone into v_phone from public.whatsapp_verification_challenges
  where id = p_id and purpose = 'account_signup' and claim_hash = p_claim_hash;
  if v_phone is null then return jsonb_build_object('status', 'not_found'); end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('whatsapp-signup-phone:' || v_phone, 0));
  select * into c from public.whatsapp_verification_challenges where id = p_id for update;

  if c.completed_at is not null then return jsonb_build_object('status', 'completed'); end if;
  if c.superseded_at is not null then return jsonb_build_object('status', 'superseded'); end if;
  if c.consumed_at is null then return jsonb_build_object('status', edra_private.whatsapp_challenge_state(c)); end if;
  if c.consumed_at < now() - interval '30 minutes' then return jsonb_build_object('status', 'expired'); end if;

  select * into existing from auth.users u where u.phone = edra_private.digits(c.phone) for update;
  has_existing := found;
  if has_existing and existing.phone_confirmed_at is not null then
    update public.whatsapp_verification_challenges set completed_at = now() where id = c.id;
    return jsonb_build_object('status', 'already_registered', 'phone', c.phone);
  end if;
  if has_existing and (nullif(existing.email, '') is not null or existing.last_sign_in_at is not null) then
    return jsonb_build_object('status', 'conflict');
  end if;

  update public.whatsapp_verification_challenges set completed_at = now() where id = c.id;
  if has_existing then
    delete from auth.sessions where user_id = existing.id;
    delete from auth.refresh_tokens where user_id = existing.id::text;
    update public.profiles set full_name = c.full_name where id = existing.id;
    return jsonb_build_object('status', 'replace', 'userId', existing.id, 'phone', c.phone, 'fullName', c.full_name);
  end if;
  return jsonb_build_object('status', 'create', 'phone', c.phone, 'fullName', c.full_name);
end;
$$;

-- The Auth write after a successful claim failed: the claim holder may try again shortly.
create function public.release_signup_whatsapp_verification(p_id uuid, p_claim_hash text)
returns boolean
language sql security definer set search_path = '' as $$
  with released as (
    update public.whatsapp_verification_challenges set completed_at = null
    where id = p_id and purpose = 'account_signup' and claim_hash = p_claim_hash
      and completed_at > now() - interval '5 minutes' and superseded_at is null
    returning 1
  )
  select exists (select 1 from released);
$$;

-- The caller's latest parent challenge.
create function public.parent_whatsapp_verification_status(p_user_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.whatsapp_verification_challenges%rowtype;
begin
  select * into c from public.whatsapp_verification_challenges
  where user_id = p_user_id and purpose = 'parent_phone'
  order by created_at desc limit 1;
  if not found then return jsonb_build_object('status', 'none'); end if;
  return jsonb_build_object('status', edra_private.whatsapp_challenge_state(c), 'id', c.id, 'phone', c.phone,
    'expiresAt', c.expires_at, 'retryAt', c.created_at + interval '30 seconds');
end;
$$;

-- The student withdrew a parent link (for example to change the number).
create function public.cancel_parent_whatsapp_verification(p_user_id uuid, p_id uuid)
returns boolean
language sql security definer set search_path = '' as $$
  with withdrawn as (
    update public.whatsapp_verification_challenges set superseded_at = now()
    where id = p_id and user_id = p_user_id and purpose = 'parent_phone' and consumed_at is null and superseded_at is null
    returning 1
  )
  select exists (select 1 from withdrawn);
$$;

-- Consumes the challenge a verified inbound message carries. p_sender is the provider's sender digits,
-- p_sent_at the provider's message timestamp. A message sent before expiry is accepted for up to five
-- minutes after it while the provider retries delivery.
create function public.consume_whatsapp_verification(
  p_message_id text, p_sender text, p_purpose text, p_token_hash text, p_sent_at timestamptz
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  previous public.whatsapp_inbound_messages%rowtype;
  c public.whatsapp_verification_challenges%rowtype;
  v_outcome text;
  account_phone text;
  parent_row integer;
begin
  if p_message_id is null or length(p_message_id) not between 1 and 200
    or p_sender is null or p_sender !~ '^[1-9][0-9]{7,14}$'
    or p_purpose is null or p_purpose not in ('account_signup', 'parent_phone')
    or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or p_sent_at is null then
    return jsonb_build_object('outcome', 'invalid');
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('whatsapp-inbound:' || p_message_id, 0));
  select * into previous from public.whatsapp_inbound_messages where message_id = p_message_id;
  if found then
    select * into c from public.whatsapp_verification_challenges where id = previous.challenge_id;
    return jsonb_build_object('outcome', previous.outcome, 'duplicate', true, 'purpose', c.purpose,
      'userId', case when previous.outcome = 'verified' then c.user_id end,
      'phone', case when previous.outcome = 'verified' then c.phone end);
  end if;

  -- Opportunistic retention: the provider stops redelivering long before this.
  delete from public.whatsapp_inbound_messages
  where message_id in (select message_id from public.whatsapp_inbound_messages
    where received_at < now() - interval '30 days' limit 100);

  if (select count(*) from public.whatsapp_inbound_messages
      where sender = p_sender and outcome <> 'verified' and received_at > now() - interval '1 hour') >= 10 then
    v_outcome := 'rate_limited';
  else
    -- Signup challenges take the per-phone lock before the row lock, in the same order as the claim.
    select * into c from public.whatsapp_verification_challenges
    where token_hash = p_token_hash and purpose = p_purpose;
    if found and c.purpose = 'account_signup' then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('whatsapp-signup-phone:' || c.phone, 0));
    end if;
    select * into c from public.whatsapp_verification_challenges
    where token_hash = p_token_hash and purpose = p_purpose
    for update;

    if not found then v_outcome := 'unknown';
    elsif c.consumed_at is not null then v_outcome := 'used';
    elsif c.superseded_at is not null then v_outcome := 'superseded';
    elsif c.attempts >= 5 then v_outcome := 'locked';
    elsif p_sent_at > c.expires_at or now() > c.expires_at + interval '5 minutes' then v_outcome := 'expired';
    elsif edra_private.digits(c.phone) <> p_sender then
      update public.whatsapp_verification_challenges set attempts = attempts + 1 where id = c.id;
      v_outcome := 'sender_mismatch';
    elsif c.purpose = 'account_signup' then
      -- Proves the phone for this registration only; no Auth account is touched here. Every other
      -- registration for the phone that is not yet completed stops, so one proof completes at most
      -- one registration and a later proof replaces an earlier unused one.
      update public.whatsapp_verification_challenges set superseded_at = now()
      where purpose = 'account_signup' and phone = c.phone and id <> c.id
        and completed_at is null and superseded_at is null;
      v_outcome := 'verified';
    else
      select nullif(u.phone, '') into account_phone from auth.users u
      where u.id = c.user_id and u.phone_confirmed_at is not null;
      if account_phone is null or account_phone = edra_private.digits(c.phone) then
        v_outcome := 'stale';
      else
        insert into public.student_profiles (user_id, parent_phone, parent_phone_verified_at)
        values (c.user_id, c.phone, now())
        on conflict (user_id) do update
        set parent_phone = excluded.parent_phone, parent_phone_verified_at = excluded.parent_phone_verified_at
        where public.student_profiles.level_id is null;
        get diagnostics parent_row = row_count;
        v_outcome := case when parent_row = 1 then 'verified' else 'already_complete' end;
      end if;
    end if;

    if v_outcome in ('verified', 'already_complete', 'stale') then
      update public.whatsapp_verification_challenges
      set consumed_at = case when v_outcome = 'verified' then now() end,
          consumed_message_id = case when v_outcome = 'verified' then p_message_id end,
          superseded_at = case when v_outcome = 'verified' then superseded_at else now() end
      where id = c.id;
    end if;
  end if;

  insert into public.whatsapp_inbound_messages (message_id, sender, outcome, challenge_id)
  values (p_message_id, p_sender, v_outcome, c.id);

  return jsonb_build_object('outcome', v_outcome, 'duplicate', false, 'purpose', c.purpose,
    'userId', case when v_outcome = 'verified' then c.user_id end,
    'phone', case when v_outcome = 'verified' then c.phone end);
end;
$$;

revoke all on function edra_private.open_whatsapp_challenge(text, uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function edra_private.whatsapp_challenge_state(public.whatsapp_verification_challenges) from public, anon, authenticated;
revoke all on function public.start_signup_whatsapp_verification(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.signup_whatsapp_verification_status(uuid, text) from public, anon, authenticated;
revoke all on function public.claim_signup_whatsapp_verification(uuid, text) from public, anon, authenticated;
revoke all on function public.release_signup_whatsapp_verification(uuid, text) from public, anon, authenticated;
revoke all on function public.start_parent_whatsapp_verification(uuid, text, text) from public, anon, authenticated;
revoke all on function public.parent_whatsapp_verification_status(uuid) from public, anon, authenticated;
revoke all on function public.cancel_parent_whatsapp_verification(uuid, uuid) from public, anon, authenticated;
revoke all on function public.consume_whatsapp_verification(text, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.start_signup_whatsapp_verification(text, text, text, text, text) to service_role;
grant execute on function public.signup_whatsapp_verification_status(uuid, text) to service_role;
grant execute on function public.claim_signup_whatsapp_verification(uuid, text) to service_role;
grant execute on function public.release_signup_whatsapp_verification(uuid, text) to service_role;
grant execute on function public.start_parent_whatsapp_verification(uuid, text, text) to service_role;
grant execute on function public.parent_whatsapp_verification_status(uuid) to service_role;
grant execute on function public.cancel_parent_whatsapp_verification(uuid, uuid) to service_role;
grant execute on function public.consume_whatsapp_verification(text, text, text, text, timestamptz) to service_role;

commit;
