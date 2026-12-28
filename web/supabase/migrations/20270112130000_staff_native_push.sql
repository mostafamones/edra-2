-- Native push (APNs/FCM) for the staff app, alongside browser push for concern notifications.
--
-- * staff_push_devices: one row per account + app installation, unique per provider token. Registered through
--   `/api/v1/account/push-devices` (any signed-in account; only concern participants ever receive anything).
-- * staff_notification_deliveries: outbox, one row per (notification, device), queued in the same transaction
--   that creates the concern notification.
-- * claim_staff_notification_deliveries judges every delivery against CURRENT state exactly as the browser push
--   claim does (unread, active participant with the same membership identity, message not deleted, ordinary
--   messages not muted and no fresh focus heartbeat) plus the recipient's staff_preferences
--   (push_messages / push_mentions / push_added), then leases it to the service-role dispatcher.
-- * Global sign-out (forget_push_subscriptions) also forgets the caller's staff devices; finished deliveries are
--   pruned with the browser outbox.
-- Additive only: no existing rows change.

begin;

create table public.staff_push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  provider text not null check (provider in ('apns', 'fcm', 'expo')),
  token text not null check (char_length(token) between 16 and 512 and token !~ '[[:space:][:cntrl:]]'),
  device_id text not null check (char_length(device_id) between 8 and 128 and device_id !~ '[[:space:][:cntrl:]]'),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check (
    provider = 'expo'
    or (platform = 'ios' and provider = 'apns')
    or (platform = 'android' and provider = 'fcm')
  ),
  unique (provider, token),
  unique (user_id, device_id)
);

alter table public.staff_push_devices enable row level security;
revoke all on table public.staff_push_devices from public, anon, authenticated;
grant all on table public.staff_push_devices to service_role;

create table public.staff_notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications(id) on delete cascade,
  device_id uuid not null references public.staff_push_devices(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'leased', 'sent', 'skipped', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  leased_until timestamptz,
  next_attempt_at timestamptz not null default clock_timestamp(),
  -- Late activity is not worth a push: undelivered items expire, as browser deliveries do.
  expires_at timestamptz not null default clock_timestamp() + interval '1 hour',
  last_status_code integer,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (notification_id, device_id)
);

create index staff_notification_deliveries_due_idx
  on public.staff_notification_deliveries (next_attempt_at)
  where status in ('pending', 'leased');
create index staff_notification_deliveries_device_idx on public.staff_notification_deliveries (device_id);
create index staff_notification_deliveries_finished_idx
  on public.staff_notification_deliveries (updated_at)
  where status in ('sent', 'skipped', 'failed');

alter table public.staff_notification_deliveries enable row level security;
revoke all on table public.staff_notification_deliveries from public, anon, authenticated;
grant all on table public.staff_notification_deliveries to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- Enqueue with the notification (same transaction as the concern action). Judgement happens at claim time.

create function edra_private.enqueue_staff_notification_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.staff_notification_deliveries (notification_id, device_id)
  select new.id, d.id from public.staff_push_devices d where d.user_id = new.recipient_id
  on conflict (notification_id, device_id) do nothing;
  return null;
end $$;

create trigger notifications_enqueue_staff_push
  after insert on public.notifications
  for each row
  execute function edra_private.enqueue_staff_notification_push();

-- The recipient's staff push preference for one notification kind (a missing row means on).
-- Settled and reopened follow browser push and have no separate preference.
create function edra_private.staff_push_kind_enabled(p_user_id uuid, p_kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'concern_message' then coalesce((select sp.push_messages from public.staff_preferences sp where sp.user_id = p_user_id), true)
    when 'concern_mention' then coalesce((select sp.push_mentions from public.staff_preferences sp where sp.user_id = p_user_id), true)
    when 'concern_added' then coalesce((select sp.push_added from public.staff_preferences sp where sp.user_id = p_user_id), true)
    when 'concern_settled' then true
    when 'concern_reopened' then true
    else false
  end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Device lifecycle (authenticated callers, own rows only).

create function public.register_staff_push_device(
  p_platform text,
  p_provider text,
  p_token text,
  p_device_id text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := auth.uid();
  v_row public.staff_push_devices;
begin
  if v_user_id is null or not edra_auth.session_allowed() then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_platform is null or p_platform not in ('ios', 'android')
    or p_provider is null or p_provider not in ('apns', 'fcm', 'expo')
    or (p_provider <> 'expo' and not ((p_platform = 'ios' and p_provider = 'apns') or (p_platform = 'android' and p_provider = 'fcm')))
    or p_token is null or char_length(p_token) not between 16 and 512 or p_token ~ '[[:space:][:cntrl:]]'
    or p_device_id is null or char_length(p_device_id) not between 8 and 128 or p_device_id ~ '[[:space:][:cntrl:]]' then
    raise exception 'validation' using errcode = 'P0001';
  end if;

  -- Account switch / shared device: the token now belongs to this account only (cascades queued deliveries).
  delete from public.staff_push_devices
  where provider = p_provider and token = p_token and user_id <> v_user_id;

  insert into public.staff_push_devices (user_id, platform, provider, token, device_id, updated_at)
  values (v_user_id, p_platform, p_provider, p_token, p_device_id, clock_timestamp())
  on conflict (user_id, device_id) do update
    set platform = excluded.platform,
        provider = excluded.provider,
        token = excluded.token,
        updated_at = excluded.updated_at
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'platform', v_row.platform,
    'provider', v_row.provider,
    'registeredAt', v_row.updated_at
  );
end $$;

create function public.unregister_staff_push_device(p_device_id text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not edra_auth.session_allowed() then
    return false;
  end if;
  if p_device_id is null or char_length(p_device_id) not between 8 and 128 then
    raise exception 'validation' using errcode = 'P0001';
  end if;
  delete from public.staff_push_devices
  where user_id = auth.uid() and device_id = p_device_id;
  return found;
end $$;

-- Global sign-out: browsers and staff app installations stop receiving push.
create or replace function public.forget_push_subscriptions()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.push_subscriptions where user_id = auth.uid();
  delete from public.staff_push_devices where user_id = auth.uid();
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Trusted dispatch (service role only).

-- Leases up to p_limit due deliveries of the given providers for 2 minutes and returns what to send. Each is
-- judged now: the same rule as claim_notification_deliveries plus the recipient's staff push preference.
create function public.claim_staff_notification_deliveries(
  p_limit integer default 20,
  p_providers text[] default array['apns', 'fcm', 'expo']::text[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_now timestamptz := clock_timestamp();
  v_out jsonb := '[]'::jsonb;
  rec record;
  n public.notifications;
  msg public.concern_messages;
  ok boolean;
begin
  if p_providers is null or cardinality(p_providers) = 0 then
    return v_out;
  end if;

  for rec in
    select d.id as delivery_id, d.notification_id, d.attempts, d.expires_at,
           dev.user_id as device_user_id, dev.platform, dev.provider, dev.token
    from public.staff_notification_deliveries d
    join public.staff_push_devices dev on dev.id = d.device_id
    where (
        (d.status = 'pending' and d.next_attempt_at <= v_now)
        or (d.status = 'leased' and d.leased_until <= v_now)
      )
      and dev.provider = any(p_providers)
    order by d.next_attempt_at, d.id
    limit v_limit
    for update of d skip locked
  loop
    select * into n from public.notifications where id = rec.notification_id;
    msg := null;
    if n.message_id is not null then
      select * into msg from public.concern_messages where id = n.message_id;
    end if;

    ok := rec.expires_at > v_now and rec.attempts < 5 and n.id is not null
      and rec.device_user_id = n.recipient_id and n.read_at is null
      and edra_private.concern_user_active(n.academy_id, n.concern_id, n.recipient_id)
      and (n.message_id is null or (msg.id is not null and msg.deleted_at is null))
      and not (n.kind = 'concern_added' and exists (select 1 from public.concerns c where c.id = n.concern_id and c.direct_key is not null))
      and edra_private.staff_push_kind_enabled(n.recipient_id, n.kind);
    if ok and n.kind = 'concern_message' then
      ok := not exists (select 1 from public.concern_participants where concern_id = n.concern_id and user_id = n.recipient_id and muted)
        and not exists (select 1 from edra_private.concern_focus f where f.user_id = n.recipient_id and f.concern_id = n.concern_id
          and f.academy_id = n.academy_id and f.seen_at > v_now - interval '45 seconds');
    end if;

    if not ok then
      update public.staff_notification_deliveries
      set status = case when rec.attempts >= 5 then 'failed' else 'skipped' end, leased_until = null, updated_at = v_now
      where id = rec.delivery_id;
      continue;
    end if;

    update public.staff_notification_deliveries
    set status = 'leased', leased_until = v_now + interval '2 minutes', updated_at = v_now
    where id = rec.delivery_id;

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'deliveryId', rec.delivery_id,
      'platform', rec.platform,
      'provider', rec.provider,
      'token', rec.token,
      'notification', edra_private.notification_json(n)
    ));
  end loop;

  return v_out;
end $$;

-- Records one outcome: sent, gone (the device row is deleted with its queue), skipped, retry (backoff 30 s
-- doubling, at least Retry-After, at most 15 min; failed after 5 attempts) or failed.
create function public.complete_staff_notification_delivery(
  p_delivery_id uuid,
  p_outcome text,
  p_status integer default null,
  p_retry_after integer default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.staff_notification_deliveries;
  v_now timestamptz := clock_timestamp();
  v_delay integer;
begin
  select * into v_row from public.staff_notification_deliveries where id = p_delivery_id and status = 'leased' for update;
  if not found then
    return;
  end if;

  if p_outcome = 'sent' then
    update public.staff_notification_deliveries
    set status = 'sent', attempts = v_row.attempts + 1, leased_until = null, last_status_code = p_status, updated_at = v_now
    where id = p_delivery_id;
  elsif p_outcome = 'gone' then
    delete from public.staff_push_devices where id = v_row.device_id;
  elsif p_outcome = 'skipped' then
    update public.staff_notification_deliveries
    set status = 'skipped', leased_until = null, last_status_code = p_status, updated_at = v_now
    where id = p_delivery_id;
  elsif p_outcome = 'retry' and v_row.attempts + 1 < 5 then
    v_delay := least(greatest(30 * power(2, v_row.attempts)::integer, coalesce(p_retry_after, 0)), 900);
    update public.staff_notification_deliveries
    set status = 'pending',
        attempts = v_row.attempts + 1,
        leased_until = null,
        next_attempt_at = v_now + make_interval(secs => v_delay),
        last_status_code = p_status,
        updated_at = v_now
    where id = p_delivery_id;
  else
    update public.staff_notification_deliveries
    set status = 'failed', attempts = v_row.attempts + 1, leased_until = null, last_status_code = p_status, updated_at = v_now
    where id = p_delivery_id;
  end if;
end $$;

-- Finished deliveries (browser and staff native) and stale focus rows are housekeeping only.
create or replace function edra_private.prune_notification_state() returns void
language sql security definer set search_path = '' as $$
  delete from public.notification_deliveries where id in (select id from public.notification_deliveries
    where state <> 'pending' and finished_at < clock_timestamp() - interval '7 days' limit 5000);
  delete from public.staff_notification_deliveries where id in (select id from public.staff_notification_deliveries
    where status in ('sent', 'skipped', 'failed') and updated_at < clock_timestamp() - interval '7 days' limit 5000);
  delete from edra_private.concern_focus where seen_at < clock_timestamp() - interval '1 day';
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Grants (default-deny; least privilege).

revoke all on function
  edra_private.enqueue_staff_notification_push(),
  edra_private.staff_push_kind_enabled(uuid, text),
  edra_private.prune_notification_state()
from public, anon, authenticated;

revoke all on function
  public.register_staff_push_device(text, text, text, text),
  public.unregister_staff_push_device(text),
  public.forget_push_subscriptions()
from public, anon;

grant execute on function
  public.register_staff_push_device(text, text, text, text),
  public.unregister_staff_push_device(text),
  public.forget_push_subscriptions()
to authenticated;

revoke all on function
  public.claim_staff_notification_deliveries(integer, text[]),
  public.complete_staff_notification_delivery(uuid, text, integer, integer)
from public, anon, authenticated;

grant execute on function
  public.claim_staff_notification_deliveries(integer, text[]),
  public.complete_staff_notification_delivery(uuid, text, integer, integer)
to service_role;

commit;
