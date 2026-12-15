-- Native password recovery: server-side single use for sealed recovery tickets and per-requester and
-- per-phone limits on recovery code verification.
--
-- The trusted API (service role only) records an attempt before it verifies a recovery code, and
-- records every ticket it issues. Setting the password first claims the ticket exclusively under a row
-- lock. Only a definite, retryable rejection (weak or reused password, Auth throttling, Auth outage
-- before the password call) releases the claim; any other outcome, including an unknown one or a
-- failed global sign-out, leaves the ticket spent. A newer ticket for the same account supersedes
-- unclaimed older ones. Requester and phone values arrive as keyed hashes; no address or phone number
-- is stored.

begin;

create table public.auth_recovery_attempts (
  id bigint generated always as identity primary key,
  requester_hash text not null check (requester_hash ~ '^[0-9a-f]{64}$'),
  phone_hash text not null check (phone_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

create index auth_recovery_attempts_requester on public.auth_recovery_attempts (requester_hash, created_at desc);
create index auth_recovery_attempts_phone on public.auth_recovery_attempts (phone_hash, created_at desc);
create index auth_recovery_attempts_created on public.auth_recovery_attempts (created_at);

create table public.auth_recovery_tickets (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- The in-flight password change holding the ticket. Cleared only by an explicit release.
  claim_id uuid,
  claimed_at timestamptz,
  spent_at timestamptz,
  constraint auth_recovery_ticket_window check (expires_at > created_at and expires_at <= created_at + interval '15 minutes'),
  constraint auth_recovery_ticket_claim check ((claim_id is null) = (claimed_at is null))
);

create index auth_recovery_tickets_user on public.auth_recovery_tickets (user_id) where spent_at is null;
create index auth_recovery_tickets_expires on public.auth_recovery_tickets (expires_at);

alter table public.auth_recovery_attempts enable row level security;
alter table public.auth_recovery_tickets enable row level security;
revoke all on public.auth_recovery_attempts from public, anon, authenticated;
revoke all on public.auth_recovery_tickets from public, anon, authenticated;

-- Records one verification attempt unless the requester (20 per 15 minutes) or the phone (5 per
-- 15 minutes) is at its limit. Every attempt counts, successful or not.
create function public.begin_recovery_verification(p_requester_hash text, p_phone_hash text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  window_length constant interval := interval '15 minutes';
  oldest timestamptz;
begin
  if p_requester_hash is null or p_requester_hash !~ '^[0-9a-f]{64}$'
    or p_phone_hash is null or p_phone_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('status', 'invalid');
  end if;

  -- Fixed order: requester, then phone.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('auth-recovery-requester:' || p_requester_hash, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('auth-recovery-phone:' || p_phone_hash, 0));

  select created_at into oldest from public.auth_recovery_attempts
  where phone_hash = p_phone_hash and created_at > now() - window_length
  order by created_at desc offset 4 limit 1;
  if oldest is null then
    select created_at into oldest from public.auth_recovery_attempts
    where requester_hash = p_requester_hash and created_at > now() - window_length
    order by created_at desc offset 19 limit 1;
  end if;
  if oldest is not null then
    return jsonb_build_object('status', 'throttled',
      'retryAfter', greatest(1, ceil(extract(epoch from (oldest + window_length - now()))))::integer);
  end if;

  -- Opportunistic retention.
  delete from public.auth_recovery_attempts
  where id in (select id from public.auth_recovery_attempts where created_at < now() - interval '1 day' limit 200);

  insert into public.auth_recovery_attempts (requester_hash, phone_hash) values (p_requester_hash, p_phone_hash);
  return jsonb_build_object('status', 'allowed');
end;
$$;

-- Records a newly sealed ticket and spends the account's unclaimed older tickets.
create function public.issue_recovery_ticket(p_id uuid, p_user_id uuid, p_expires_at timestamptz)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_id is null or p_user_id is null or p_expires_at is null
    or p_expires_at <= now() or p_expires_at > now() + interval '15 minutes' then
    return false;
  end if;

  delete from public.auth_recovery_tickets
  where id in (select id from public.auth_recovery_tickets where expires_at < now() - interval '1 day' limit 100);

  update public.auth_recovery_tickets set spent_at = now()
  where user_id = p_user_id and spent_at is null and claim_id is null;

  insert into public.auth_recovery_tickets (id, user_id, expires_at) values (p_id, p_user_id, p_expires_at);
  return true;
end;
$$;

-- Exclusive claim for one password change. Concurrent claims wait on the row lock and then fail.
create function public.claim_recovery_ticket(p_id uuid, p_claim_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_id is null or p_claim_id is null then return false; end if;
  update public.auth_recovery_tickets set claim_id = p_claim_id, claimed_at = now()
  where id = p_id and claim_id is null and spent_at is null and expires_at > now();
  return found;
end;
$$;

-- Returns the ticket after a definite rejection that left the password unchanged.
create function public.release_recovery_ticket(p_id uuid, p_claim_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_id is null or p_claim_id is null then return false; end if;
  update public.auth_recovery_tickets set claim_id = null, claimed_at = null
  where id = p_id and claim_id = p_claim_id and spent_at is null and expires_at > now();
  return found;
end;
$$;

-- Marks the claimed ticket used. A claim that is never released is already unusable; this records it.
create function public.spend_recovery_ticket(p_id uuid, p_claim_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_id is null or p_claim_id is null then return false; end if;
  update public.auth_recovery_tickets set spent_at = now()
  where id = p_id and claim_id = p_claim_id and spent_at is null;
  return found;
end;
$$;

revoke all on function public.begin_recovery_verification(text, text) from public, anon, authenticated;
revoke all on function public.issue_recovery_ticket(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.claim_recovery_ticket(uuid, uuid) from public, anon, authenticated;
revoke all on function public.release_recovery_ticket(uuid, uuid) from public, anon, authenticated;
revoke all on function public.spend_recovery_ticket(uuid, uuid) from public, anon, authenticated;
grant execute on function public.begin_recovery_verification(text, text) to service_role;
grant execute on function public.issue_recovery_ticket(uuid, uuid, timestamptz) to service_role;
grant execute on function public.claim_recovery_ticket(uuid, uuid) to service_role;
grant execute on function public.release_recovery_ticket(uuid, uuid) to service_role;
grant execute on function public.spend_recovery_ticket(uuid, uuid) to service_role;

commit;
