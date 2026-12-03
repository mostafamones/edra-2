-- Platform admin workspace: access registry, audit logs, web presence heartbeats,
-- bounded video playback hours, overview aggregates, and independent customer/billing records.

begin;

-- ---------------------------------------------------------------------------------------------
-- 1. Platform access registry and audit trail (server-managed, never granted by academy roles).

create table edra_private.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('developer', 'product_manager')),
  can_edit_customers_billing boolean not null default false,
  can_manage_access boolean not null default false,
  granted_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint platform_admins_revocation_shape check ((revoked_at is null) = (revoked_by is null))
);

create table edra_private.platform_access_events (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  target_user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('granted', 'updated', 'revoked', 'restored')),
  changed_fields jsonb not null,
  occurred_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index platform_access_events_target_idx
  on edra_private.platform_access_events (target_user_id, occurred_at desc, id desc);
create index platform_access_events_occurred_idx
  on edra_private.platform_access_events (occurred_at desc, id desc);

alter table edra_private.platform_admins enable row level security;
alter table edra_private.platform_access_events enable row level security;
revoke all on edra_private.platform_admins, edra_private.platform_access_events
  from public, anon, authenticated, service_role;

-- Resolves the active platform admin row for the current authenticated, ordinary-grade session.
-- Synthetic preview accounts and academy roles never grant platform admin access.
create function edra_private.current_platform_admin()
returns edra_private.platform_admins
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  row_val edra_private.platform_admins%rowtype;
begin
  if actor is null or not edra_auth.session_allowed() then
    return null;
  end if;
  if exists (select 1 from edra_private.dev_accounts d where d.user_id = actor) then
    return null;
  end if;
  select p.* into row_val
  from edra_private.platform_admins p
  where p.user_id = actor and p.revoked_at is null;
  if not found then
    return null;
  end if;
  return row_val;
end;
$$;

create function edra_private.admin_require_read()
returns edra_private.platform_admins
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  admin_row edra_private.platform_admins%rowtype;
begin
  admin_row := edra_private.current_platform_admin();
  if admin_row.user_id is null then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  return admin_row;
end;
$$;

create function edra_private.admin_require_billing_edit()
returns edra_private.platform_admins
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  admin_row edra_private.platform_admins%rowtype;
begin
  admin_row := edra_private.admin_require_read();
  if not admin_row.can_edit_customers_billing then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  return admin_row;
end;
$$;

create function edra_private.admin_require_access_manager()
returns edra_private.platform_admins
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  admin_row edra_private.platform_admins%rowtype;
begin
  admin_row := edra_private.admin_require_read();
  if not admin_row.can_manage_access then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  return admin_row;
end;
$$;

revoke all on function edra_private.current_platform_admin(), edra_private.admin_require_read(),
  edra_private.admin_require_billing_edit(), edra_private.admin_require_access_manager()
  from public, anon, authenticated;

create function public.admin_access_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  admin_row edra_private.platform_admins%rowtype;
begin
  admin_row := edra_private.current_platform_admin();
  if admin_row.user_id is null then
    return jsonb_build_object('authorized', false);
  end if;
  return jsonb_build_object(
    'authorized', true,
    'userId', admin_row.user_id,
    'role', admin_row.role,
    'canEditCustomersBilling', admin_row.can_edit_customers_billing,
    'canManageAccess', admin_row.can_manage_access
  );
end;
$$;

revoke all on function public.admin_access_context() from public, anon, authenticated;
grant execute on function public.admin_access_context() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Web presence heartbeats (staff and student web; deduplicated across tabs and devices).

create table edra_private.web_presence (
  user_id uuid not null references auth.users(id) on delete cascade,
  surface text not null check (surface in ('staff', 'student')),
  academy_scope uuid not null default '00000000-0000-0000-0000-000000000000'::uuid,
  academy_id uuid references public.academies(id) on delete cascade,
  last_seen_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (user_id, surface, academy_scope),
  constraint web_presence_scope_shape check (
    (academy_id is null and academy_scope = '00000000-0000-0000-0000-000000000000'::uuid)
    or (academy_id is not null and academy_scope = academy_id)
  )
);

create index web_presence_last_seen_idx on edra_private.web_presence (last_seen_at desc);
create index web_presence_academy_idx on edra_private.web_presence (academy_id, last_seen_at desc)
  where academy_id is not null;

alter table edra_private.web_presence enable row level security;
revoke all on edra_private.web_presence from public, anon, authenticated, service_role;

create function public.record_web_presence(p_surface text, p_academy_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  now_ts timestamptz := pg_catalog.clock_timestamp();
  scope_id uuid := coalesce(p_academy_id, '00000000-0000-0000-0000-000000000000'::uuid);
begin
  if actor is null or not edra_auth.session_allowed() then
    raise exception using errcode = 'P0001', message = 'unauthenticated';
  end if;
  if p_surface is null or p_surface not in ('staff', 'student') then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  -- Never count synthetic preview accounts or synthetic academies in live usage.
  if exists (select 1 from edra_private.dev_accounts d where d.user_id = actor) then
    return jsonb_build_object('recorded', false, 'reason', 'synthetic');
  end if;
  if p_academy_id is not null then
    if exists (select 1 from edra_private.dev_runs dr where dr.academy_id = p_academy_id) then
      return jsonb_build_object('recorded', false, 'reason', 'synthetic');
    end if;
    if p_surface = 'staff' then
      if not exists (
        select 1 from public.academy_memberships m
        where m.academy_id = p_academy_id and m.user_id = actor and m.suspended_at is null
      ) then
        raise exception using errcode = 'P0001', message = 'forbidden';
      end if;
    else
      if not exists (
        select 1 from public.academy_student_profiles sp
        where sp.academy_id = p_academy_id and sp.user_id = actor and sp.linked_at is not null
      ) then
        raise exception using errcode = 'P0001', message = 'forbidden';
      end if;
    end if;
  end if;

  insert into edra_private.web_presence (user_id, surface, academy_scope, academy_id, last_seen_at)
  values (actor, p_surface, scope_id, p_academy_id, now_ts)
  on conflict (user_id, surface, academy_scope) do update
    set last_seen_at = excluded.last_seen_at
    where excluded.last_seen_at - edra_private.web_presence.last_seen_at >= interval '30 seconds';

  -- Opportunistic expiry of stale rows well past the 2-minute active window.
  delete from edra_private.web_presence
  where last_seen_at < now_ts - interval '15 minutes';

  return jsonb_build_object('recorded', true, 'at', now_ts);
end;
$$;

revoke all on function public.record_web_presence(text, uuid) from public, anon, authenticated;
grant execute on function public.record_web_presence(text, uuid) to authenticated;

create function public.admin_live_users(p_academy_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  now_ts timestamptz := pg_catalog.clock_timestamp();
  cutoff timestamptz := now_ts - interval '2 minutes';
  total_count bigint;
  staff_count bigint;
  student_count bigint;
begin
  perform edra_private.admin_require_read();
  if p_academy_id is not null then
    if not exists (
      select 1 from public.academies a
      where a.id = p_academy_id
        and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
    ) then
      raise exception using errcode = 'P0001', message = 'not_found';
    end if;
  end if;

  select
    count(distinct p.user_id),
    count(distinct p.user_id) filter (where p.surface = 'staff'),
    count(distinct p.user_id) filter (where p.surface = 'student')
  into total_count, staff_count, student_count
  from edra_private.web_presence p
  where p.last_seen_at >= cutoff
    and not exists (select 1 from edra_private.dev_accounts d where d.user_id = p.user_id)
    and (p.academy_id is null or not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = p.academy_id))
    and (p_academy_id is null or p.academy_id = p_academy_id);

  return jsonb_build_object(
    'total', coalesce(total_count, 0),
    'staff', coalesce(staff_count, 0),
    'student', coalesce(student_count, 0),
    'windowSeconds', 120,
    'asOf', now_ts
  );
end;
$$;

revoke all on function public.admin_live_users(uuid) from public, anon, authenticated;
grant execute on function public.admin_live_users(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Video playback hours tracking (bounded, retry-safe, aggregated by academy and Cairo day).

create table edra_private.platform_tracking_metadata (
  key text primary key,
  started_at timestamptz not null default now()
);

insert into edra_private.platform_tracking_metadata (key, started_at)
values ('video_playback_hours', now());

create table edra_private.content_playback_daily (
  academy_id uuid not null references public.academies(id) on delete cascade,
  day date not null,
  played_seconds numeric(12, 2) not null default 0 check (played_seconds >= 0),
  primary key (academy_id, day)
);

create index content_playback_daily_day_idx on edra_private.content_playback_daily (day desc, academy_id);

alter table edra_private.platform_tracking_metadata enable row level security;
alter table edra_private.content_playback_daily enable row level security;
revoke all on edra_private.platform_tracking_metadata, edra_private.content_playback_daily
  from public, anon, authenticated, service_role;

alter table edra_private.content_progress_sessions
  add column played_seconds numeric(10, 2) not null default 0 check (played_seconds >= 0 and played_seconds <= 43200);

drop function public.save_my_content_progress(uuid, uuid, uuid, integer, numeric, jsonb);

create function public.save_my_content_progress(
  p_academy_id uuid,
  p_unit_id uuid,
  p_session_id uuid,
  p_sequence integer,
  p_position numeric,
  p_ranges jsonb,
  p_played_seconds numeric default 0
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  scope jsonb;
  session edra_private.content_progress_sessions;
  progress edra_private.content_video_progress;
  item jsonb;
  part jsonb;
  coverage nummultirange := '{}';
  duration numeric;
  lower_bound numeric;
  upper_bound numeric;
  now_ts timestamptz := pg_catalog.clock_timestamp();
  cairo_day date := (now_ts at time zone 'Africa/Cairo')::date;
  raw_delta numeric;
  max_elapsed numeric;
  delta_played numeric := 0;
begin
  scope := edra_private.learning_student(p_academy_id, p_unit_id);
  select * into session from edra_private.content_progress_sessions where id = p_session_id
    and annual_record_id = (scope ->> 'record')::uuid and unit_id = p_unit_id for update;
  if not found then raise exception 'material_unavailable'; end if;
  perform public.authorize_content_material(p_academy_id, p_unit_id, session.item_id);
  select value into item from jsonb_array_elements(scope -> 'document' -> 'items') where value ->> 'id' = session.item_id::text;
  if (item ->> 'assetId')::uuid is distinct from session.asset_id then raise exception 'content_conflict'; end if;
  select duration_seconds into duration from public.content_assets where id = session.asset_id;
  if duration is null then raise exception 'progress_unavailable'; end if;
  if p_sequence is null or p_sequence < 1 or p_position is null or p_position < 0 or p_position > duration
    or p_position::text in ('NaN', 'Infinity', '-Infinity')
    or p_played_seconds is null or p_played_seconds < 0 or p_played_seconds > 43200
    or p_played_seconds::text in ('NaN', 'Infinity', '-Infinity')
    or jsonb_typeof(p_ranges) is distinct from 'array' or jsonb_array_length(p_ranges) > 100 then
    raise exception 'validation';
  end if;
  for part in select value from jsonb_array_elements(p_ranges) loop
    if jsonb_typeof(part) is distinct from 'array' or jsonb_array_length(part) <> 2
      or jsonb_typeof(part -> 0) is distinct from 'number' or jsonb_typeof(part -> 1) is distinct from 'number' then
      raise exception 'validation';
    end if;
    lower_bound := (part ->> 0)::numeric;
    upper_bound := (part ->> 1)::numeric;
    if lower_bound < 0 or upper_bound > duration or lower_bound >= upper_bound then
      raise exception 'validation';
    end if;
    coverage := coverage + nummultirange(numrange(lower_bound, upper_bound, '[)'));
  end loop;
  select * into strict progress from edra_private.content_video_progress where annual_record_id = session.annual_record_id
    and unit_id = p_unit_id and asset_id = session.asset_id for update;
  if p_sequence > session.sequence then
    -- Cumulative played_seconds per session prevents double-counting on uncertain retries.
    raw_delta := greatest(0::numeric, p_played_seconds - session.played_seconds);
    max_elapsed := greatest(15::numeric, extract(epoch from (now_ts - session.created_at))::numeric + 15 - session.played_seconds);
    delta_played := round(least(raw_delta, 300::numeric, max_elapsed), 2);

    update edra_private.content_video_progress set watched = watched + coverage,
      position_seconds = case when resume_session = p_session_id then p_position else position_seconds end,
      updated_at = now_ts
      where annual_record_id = session.annual_record_id and unit_id = p_unit_id and asset_id = session.asset_id
      returning * into progress;

    update edra_private.content_progress_sessions
      set sequence = p_sequence, played_seconds = session.played_seconds + delta_played
      where id = p_session_id
      returning * into session;

    if delta_played > 0 and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = p_academy_id) then
      insert into edra_private.content_playback_daily (academy_id, day, played_seconds)
      values (p_academy_id, cairo_day, delta_played)
      on conflict (academy_id, day) do update
        set played_seconds = edra_private.content_playback_daily.played_seconds + excluded.played_seconds;
    end if;
  end if;
  return jsonb_build_object(
    'positionSeconds', progress.position_seconds,
    'watchedSeconds', edra_private.content_watched(progress.watched),
    'durationSeconds', duration,
    'completed', edra_private.content_watched(progress.watched) >= duration * 0.9,
    'playedSeconds', session.played_seconds
  );
end;
$$;

revoke all on function public.save_my_content_progress(uuid, uuid, uuid, integer, numeric, jsonb, numeric)
  from public, anon, authenticated;
grant execute on function public.save_my_content_progress(uuid, uuid, uuid, integer, numeric, jsonb, numeric)
  to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Customers and commercial terms (independent of academy membership and academic records).

create table edra_private.academy_customers (
  academy_id uuid primary key references public.academies(id) on delete cascade,
  customer_status text not null default 'prospect'
    check (customer_status in ('prospect', 'trial', 'active', 'paused', 'churned')),
  business_contact_name text check (business_contact_name is null or char_length(btrim(business_contact_name)) <= 120),
  business_contact_phone text check (business_contact_phone is null or char_length(btrim(business_contact_phone)) <= 40),
  business_contact_email text check (business_contact_email is null or char_length(btrim(business_contact_email)) <= 160),
  follow_up_at timestamptz,
  follow_up_note text check (follow_up_note is null or char_length(btrim(follow_up_note)) <= 500),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table edra_private.academy_customer_notes (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null references public.academies(id) on delete cascade,
  kind text not null default 'note' check (kind in ('note', 'follow_up')),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  due_at timestamptz,
  completed_at timestamptz,
  completed_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index academy_customer_notes_academy_idx
  on edra_private.academy_customer_notes (academy_id, created_at desc, id desc);

create table edra_private.academy_billing_terms (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null references public.academies(id) on delete cascade,
  plan_kind text not null check (plan_kind in ('flat_monthly', 'per_student_monthly')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount_minor integer not null check (amount_minor >= 0),
  effective_date date not null,
  note text check (note is null or char_length(btrim(note)) <= 500),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index academy_billing_terms_lookup_idx
  on edra_private.academy_billing_terms (academy_id, effective_date desc, created_at desc, id desc);

create table edra_private.academy_billing_quantities (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null references public.academies(id) on delete cascade,
  quantity integer not null check (quantity >= 0),
  effective_date date not null,
  operator_id uuid references auth.users(id) on delete set null,
  note text check (note is null or char_length(btrim(note)) <= 500),
  created_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index academy_billing_quantities_lookup_idx
  on edra_private.academy_billing_quantities (academy_id, effective_date desc, created_at desc, id desc);

create table edra_private.platform_commercial_events (
  id bigint generated always as identity primary key,
  academy_id uuid not null references public.academies(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (action in (
    'customer_updated', 'note_added', 'follow_up_added', 'follow_up_completed', 'plan_recorded', 'quantity_confirmed'
  )),
  changed_fields jsonb not null,
  occurred_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index platform_commercial_events_academy_idx
  on edra_private.platform_commercial_events (academy_id, occurred_at desc, id desc);

alter table edra_private.academy_customers enable row level security;
alter table edra_private.academy_customer_notes enable row level security;
alter table edra_private.academy_billing_terms enable row level security;
alter table edra_private.academy_billing_quantities enable row level security;
alter table edra_private.platform_commercial_events enable row level security;

revoke all on edra_private.academy_customers, edra_private.academy_customer_notes,
  edra_private.academy_billing_terms, edra_private.academy_billing_quantities,
  edra_private.platform_commercial_events
  from public, anon, authenticated, service_role;

create function edra_private.academy_billing_estimate(p_academy_id uuid, p_as_of_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  term_row edra_private.academy_billing_terms%rowtype;
  qty_row edra_private.academy_billing_quantities%rowtype;
  operator_name text;
begin
  select t.* into term_row
  from edra_private.academy_billing_terms t
  where t.academy_id = p_academy_id and t.effective_date <= p_as_of_date
  order by t.effective_date desc, t.created_at desc, t.id desc
  limit 1;

  if not found then
    return jsonb_build_object(
      'asOfDate', p_as_of_date,
      'status', 'unavailable',
      'reason', 'no_plan',
      'currency', null,
      'monthlyMinor', null,
      'term', null,
      'quantity', null
    );
  end if;

  select q.* into qty_row
  from edra_private.academy_billing_quantities q
  where q.academy_id = p_academy_id and q.effective_date <= p_as_of_date
  order by q.effective_date desc, q.created_at desc, q.id desc
  limit 1;

  if qty_row.id is not null and qty_row.operator_id is not null then
    select coalesce(p.display_name, p.full_name) into operator_name from public.profiles p where p.id = qty_row.operator_id;
  end if;

  if term_row.plan_kind = 'flat_monthly' then
    return jsonb_build_object(
      'asOfDate', p_as_of_date,
      'status', 'available',
      'reason', 'ok',
      'currency', term_row.currency,
      'monthlyMinor', term_row.amount_minor::bigint,
      'term', jsonb_build_object(
        'id', term_row.id,
        'planKind', term_row.plan_kind,
        'currency', term_row.currency,
        'amountMinor', term_row.amount_minor,
        'effectiveDate', term_row.effective_date
      ),
      'quantity', case when qty_row.id is not null then jsonb_build_object(
        'id', qty_row.id,
        'quantity', qty_row.quantity,
        'effectiveDate', qty_row.effective_date,
        'operatorId', qty_row.operator_id,
        'operatorName', operator_name
      ) else null end
    );
  end if;

  if qty_row.id is null then
    return jsonb_build_object(
      'asOfDate', p_as_of_date,
      'status', 'unavailable',
      'reason', 'missing_confirmed_quantity',
      'currency', term_row.currency,
      'monthlyMinor', null,
      'term', jsonb_build_object(
        'id', term_row.id,
        'planKind', term_row.plan_kind,
        'currency', term_row.currency,
        'amountMinor', term_row.amount_minor,
        'effectiveDate', term_row.effective_date
      ),
      'quantity', null
    );
  end if;

  return jsonb_build_object(
    'asOfDate', p_as_of_date,
    'status', 'available',
    'reason', 'ok',
    'currency', term_row.currency,
    'monthlyMinor', term_row.amount_minor::bigint * qty_row.quantity::bigint,
    'term', jsonb_build_object(
      'id', term_row.id,
      'planKind', term_row.plan_kind,
      'currency', term_row.currency,
      'amountMinor', term_row.amount_minor,
      'effectiveDate', term_row.effective_date
    ),
    'quantity', jsonb_build_object(
      'id', qty_row.id,
      'quantity', qty_row.quantity,
      'effectiveDate', qty_row.effective_date,
      'operatorId', qty_row.operator_id,
      'operatorName', operator_name
    )
  );
end;
$$;

revoke all on function edra_private.academy_billing_estimate(uuid, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. Overview aggregate RPC (Cairo reporting dates, synthetic exclusion, zero student PII).

create function public.admin_overview(p_academy_id uuid default null, p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  now_ts timestamptz := pg_catalog.clock_timestamp();
  cairo_today date := (now_ts at time zone 'Africa/Cairo')::date;
  cur_start_date date;
  cur_end_date date;
  prev_start_date date;
  prev_end_date date;
  cur_start_ts timestamptz;
  cur_end_ts timestamptz;
  prev_start_ts timestamptz;
  prev_end_ts timestamptz;
  tracking_started_at timestamptz;
  tracking_start_date date;
  academies_list jsonb;
  accounts_json jsonb;
  students_json jsonb;
  staff_json jsonb;
  academies_json jsonb;
  sessions_json jsonb;
  assessments_json jsonb;
  hours_json jsonb;
  trend_json jsonb;
  attention_json jsonb;
begin
  perform edra_private.admin_require_read();
  if p_days is null or p_days not in (7, 30, 90) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  if p_academy_id is not null then
    if not exists (
      select 1 from public.academies a
      where a.id = p_academy_id
        and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
    ) then
      raise exception using errcode = 'P0001', message = 'not_found';
    end if;
  end if;

  cur_start_date := cairo_today - (p_days - 1);
  cur_end_date := cairo_today + 1;
  prev_start_date := cur_start_date - p_days;
  prev_end_date := cur_start_date;

  cur_start_ts := (cur_start_date::timestamp at time zone 'Africa/Cairo');
  cur_end_ts := (cur_end_date::timestamp at time zone 'Africa/Cairo');
  prev_start_ts := (prev_start_date::timestamp at time zone 'Africa/Cairo');
  prev_end_ts := (prev_end_date::timestamp at time zone 'Africa/Cairo');

  select started_at into tracking_started_at
  from edra_private.platform_tracking_metadata where key = 'video_playback_hours';
  tracking_start_date := (tracking_started_at at time zone 'Africa/Cairo')::date;

  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'slug', a.slug) order by lower(a.name), a.id), '[]'::jsonb)
  into academies_list
  from public.academies a
  where not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id);

  -- Accounts: platform-wide nonsynthetic auth.users; per academy, distinct verified student links + nonsuspended staff.
  if p_academy_id is null then
    select jsonb_build_object(
      'scope', 'platform',
      'currentTotal', count(*) filter (where u.deleted_at is null),
      'periodNew', count(*) filter (where u.deleted_at is null and u.created_at >= cur_start_ts and u.created_at < cur_end_ts),
      'previousNew', count(*) filter (where u.deleted_at is null and u.created_at >= prev_start_ts and u.created_at < prev_end_ts),
      'studentLinks', null,
      'staffAccounts', null
    )
    into accounts_json
    from auth.users u
    where not exists (select 1 from edra_private.dev_accounts da where da.user_id = u.id);
  else
    with student_users as (
      select distinct sp.user_id, sp.linked_at as linked_at
      from public.academy_student_profiles sp
      join auth.users u on u.id = sp.user_id and u.deleted_at is null
      where sp.academy_id = p_academy_id
        and sp.user_id is not null and sp.linked_at is not null
        and not exists (select 1 from edra_private.dev_accounts da where da.user_id = sp.user_id)
    ),
    staff_users as (
      select distinct m.user_id, m.created_at
      from public.academy_memberships m
      join auth.users u on u.id = m.user_id and u.deleted_at is null
      where m.academy_id = p_academy_id
        and m.suspended_at is null
        and not exists (select 1 from edra_private.dev_accounts da where da.user_id = m.user_id)
    ),
    combined as (
      select user_id, min(at_ts) as first_at from (
        select user_id, linked_at as at_ts from student_users
        union all
        select user_id, created_at as at_ts from staff_users
      ) x group by user_id
    )
    select jsonb_build_object(
      'scope', 'academy',
      'currentTotal', (select count(*) from combined),
      'periodNew', (select count(*) from combined where first_at >= cur_start_ts and first_at < cur_end_ts),
      'previousNew', (select count(*) from combined where first_at >= prev_start_ts and first_at < prev_end_ts),
      'studentLinks', (select count(*) from student_users),
      'staffAccounts', (select count(*) from staff_users)
    ) into accounts_json;
  end if;

  -- Student records: nonarchived annual records in open academic years, including unlinked records.
  select jsonb_build_object(
    'currentTotal', count(*),
    'periodNew', count(*) filter (where r.created_at >= cur_start_ts and r.created_at < cur_end_ts),
    'previousNew', count(*) filter (where r.created_at >= prev_start_ts and r.created_at < prev_end_ts)
  )
  into students_json
  from public.annual_student_records r
  join public.academic_years y on y.id = r.academic_year_id and y.closed_at is null
  join public.academies a on a.id = r.academy_id
  where r.archived_at is null
    and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
    and (p_academy_id is null or r.academy_id = p_academy_id);

  -- Staff: distinct accounts with nonsuspended staff memberships; role breakdowns within an academy.
  select jsonb_build_object(
    'currentTotal', count(distinct m.user_id),
    'roleBreakdown', case when p_academy_id is not null then jsonb_build_object(
      'owner', count(distinct m.user_id) filter (where m.role = 'owner'),
      'head_admin', count(distinct m.user_id) filter (where m.role = 'head_admin'),
      'admin', count(distinct m.user_id) filter (where m.role = 'admin'),
      'instructor', count(distinct m.user_id) filter (where m.role = 'instructor')
    ) else null end
  )
  into staff_json
  from public.academy_memberships m
  join public.academies a on a.id = m.academy_id
  where m.suspended_at is null
    and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
    and not exists (select 1 from edra_private.dev_accounts da where da.user_id = m.user_id)
    and (p_academy_id is null or m.academy_id = p_academy_id);

  -- Academies: current nonsynthetic academies and period creations.
  select jsonb_build_object(
    'currentTotal', count(*),
    'periodNew', count(*) filter (where a.created_at >= cur_start_ts and a.created_at < cur_end_ts),
    'previousNew', count(*) filter (where a.created_at >= prev_start_ts and a.created_at < prev_end_ts)
  )
  into academies_json
  from public.academies a
  where not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
    and (p_academy_id is null or a.id = p_academy_id);

  -- Sessions: nonarchived teaching sessions started in the period, live vs ended distinguished.
  select jsonb_build_object(
    'periodTotal', count(*) filter (where s.started_at >= cur_start_ts and s.started_at < cur_end_ts),
    'live', count(*) filter (where s.started_at >= cur_start_ts and s.started_at < cur_end_ts and s.state = 'live'),
    'ended', count(*) filter (where s.started_at >= cur_start_ts and s.started_at < cur_end_ts and s.state = 'ended'),
    'previousTotal', count(*) filter (where s.started_at >= prev_start_ts and s.started_at < prev_end_ts)
  )
  into sessions_json
  from public.sessions s
  join public.academies a on a.id = s.academy_id
  where s.archived_at is null
    and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
    and (p_academy_id is null or s.academy_id = p_academy_id);

  -- Assessments: exams and assignments (draft vs published), counting converted quizzes once via public.exams.
  with exam_rows as (
    select
      x.id,
      x.created_at,
      case when edra_private.exam_phase(x, now_ts) in ('preparing', 'ready') then 'draft' else 'published' end as bucket
    from public.exams x
    join public.academies a on a.id = x.academy_id
    where x.archived_at is null
      and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
      and (p_academy_id is null or x.academy_id = p_academy_id)
  ),
  assignment_rows as (
    select
      asn.id,
      asn.created_at,
      case when edra_private.assignment_ready(asn.id) then 'published' else 'draft' end as bucket
    from public.assignments asn
    join public.academies a on a.id = asn.academy_id
    where asn.state <> 'archived' and asn.archived_at is null
      and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
      and (p_academy_id is null or asn.academy_id = p_academy_id)
  )
  select jsonb_build_object(
    'total', (select count(*) from exam_rows) + (select count(*) from assignment_rows),
    'exams', jsonb_build_object(
      'total', (select count(*) from exam_rows),
      'draft', (select count(*) from exam_rows where bucket = 'draft'),
      'published', (select count(*) from exam_rows where bucket = 'published')
    ),
    'assignments', jsonb_build_object(
      'total', (select count(*) from assignment_rows),
      'draft', (select count(*) from assignment_rows where bucket = 'draft'),
      'published', (select count(*) from assignment_rows where bucket = 'published')
    ),
    'periodNew', (select count(*) from exam_rows where created_at >= cur_start_ts and created_at < cur_end_ts)
      + (select count(*) from assignment_rows where created_at >= cur_start_ts and created_at < cur_end_ts),
    'previousNew', (select count(*) from exam_rows where created_at >= prev_start_ts and created_at < prev_end_ts)
      + (select count(*) from assignment_rows where created_at >= prev_start_ts and created_at < prev_end_ts)
  ) into assessments_json;

  -- Hours watched + verified player coverage + tracking start date.
  with playback as (
    select
      coalesce(sum(d.played_seconds) filter (where d.day >= cur_start_date and d.day < cur_end_date), 0) as cur_sec,
      coalesce(sum(d.played_seconds) filter (where d.day >= prev_start_date and d.day < prev_end_date), 0) as prev_sec
    from edra_private.content_playback_daily d
    where not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = d.academy_id)
      and (p_academy_id is null or d.academy_id = p_academy_id)
  ),
  video_assets as (
    select
      count(*) as total_videos,
      count(*) filter (where ca.playback_id is not null and ca.youtube_id is null) as tracked_mux,
      count(*) filter (where ca.youtube_id is not null and ca.duration_seconds is not null) as tracked_youtube,
      count(*) filter (where ca.youtube_id is not null and ca.duration_seconds is null) as untracked_youtube,
      count(*) filter (where ca.playback_id is null and ca.youtube_id is null) as other_untracked
    from public.content_assets ca
    join public.academies a on a.id = ca.academy_id
    where ca.kind = 'video'
      and ca.status = 'ready'
      and ca.deletion_token is null
      and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
      and (p_academy_id is null or ca.academy_id = p_academy_id)
  )
  select jsonb_build_object(
    'trackingStartedAt', tracking_started_at,
    'trackingStartDateCairo', tracking_start_date,
    'trackingStatus', case
      when cairo_today < tracking_start_date then 'not_started'
      when cur_start_date < tracking_start_date then 'partial'
      else 'active'
    end,
    'periodHours', round((p.cur_sec / 3600.0)::numeric, 2),
    'previousHours', case
      when prev_end_date <= tracking_start_date then null
      else round((p.prev_sec / 3600.0)::numeric, 2)
    end,
    'coverage', jsonb_build_object(
      'totalVideoAssets', v.total_videos,
      'trackedMuxAssets', v.tracked_mux,
      'trackedYoutubeAssets', v.tracked_youtube,
      'untrackedYoutubeAssets', v.untracked_youtube,
      'otherUntrackedAssets', v.other_untracked
    )
  )
  into hours_json
  from playback p cross join video_assets v;

  -- Daily Cairo trend across the selected range.
  with days as (
    select generate_series(cur_start_date, cairo_today, interval '1 day')::date as d
  ),
  d_academies as (
    select (a.created_at at time zone 'Africa/Cairo')::date as d, count(*) as c
    from public.academies a
    where a.created_at >= cur_start_ts and a.created_at < cur_end_ts
      and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
      and (p_academy_id is null or a.id = p_academy_id)
    group by 1
  ),
  d_accounts as (
    select (u.created_at at time zone 'Africa/Cairo')::date as d, count(*) as c
    from auth.users u
    where u.deleted_at is null
      and u.created_at >= cur_start_ts and u.created_at < cur_end_ts
      and not exists (select 1 from edra_private.dev_accounts da where da.user_id = u.id)
      and (p_academy_id is null or exists (
        select 1 from public.academy_memberships m where m.academy_id = p_academy_id and m.user_id = u.id and m.suspended_at is null
      ) or exists (
        select 1 from public.academy_student_profiles sp where sp.academy_id = p_academy_id and sp.user_id = u.id and sp.linked_at is not null
      ))
    group by 1
  ),
  d_students as (
    select (r.created_at at time zone 'Africa/Cairo')::date as d, count(*) as c
    from public.annual_student_records r
    join public.academic_years y on y.id = r.academic_year_id and y.closed_at is null
    where r.archived_at is null
      and r.created_at >= cur_start_ts and r.created_at < cur_end_ts
      and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = r.academy_id)
      and (p_academy_id is null or r.academy_id = p_academy_id)
    group by 1
  ),
  d_sessions as (
    select (s.started_at at time zone 'Africa/Cairo')::date as d, count(*) as c
    from public.sessions s
    where s.archived_at is null
      and s.started_at >= cur_start_ts and s.started_at < cur_end_ts
      and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = s.academy_id)
      and (p_academy_id is null or s.academy_id = p_academy_id)
    group by 1
  ),
  d_hours as (
    select p.day as d, round((sum(p.played_seconds) / 3600.0)::numeric, 2) as h
    from edra_private.content_playback_daily p
    where p.day >= cur_start_date and p.day < cur_end_date
      and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = p.academy_id)
      and (p_academy_id is null or p.academy_id = p_academy_id)
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'date', days.d,
    'academies', coalesce(da.c, 0),
    'accounts', coalesce(du.c, 0),
    'studentRecords', coalesce(ds.c, 0),
    'sessions', coalesce(dse.c, 0),
    'hoursWatched', coalesce(dh.h, 0)
  ) order by days.d), '[]'::jsonb)
  into trend_json
  from days
  left join d_academies da on da.d = days.d
  left join d_accounts du on du.d = days.d
  left join d_students ds on ds.d = days.d
  left join d_sessions dse on dse.d = days.d
  left join d_hours dh on dh.d = days.d;

  -- Attention items: missing billing quantities and overdue customer follow-ups.
  with missing_qty as (
    select
      'missing_billing_quantity'::text as kind,
      a.id as academy_id,
      a.name as academy_name,
      t.effective_date::text as detail,
      t.created_at as sort_at
    from public.academies a
    cross join lateral (
      select term.* from edra_private.academy_billing_terms term
      where term.academy_id = a.id and term.effective_date <= cairo_today
      order by term.effective_date desc, term.created_at desc, term.id desc limit 1
    ) t
    where not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
      and (p_academy_id is null or a.id = p_academy_id)
      and t.plan_kind = 'per_student_monthly'
      and not exists (
        select 1 from edra_private.academy_billing_quantities q
        where q.academy_id = a.id and q.effective_date <= cairo_today
      )
  ),
  overdue_follow_ups as (
    select
      'overdue_follow_up'::text as kind,
      a.id as academy_id,
      a.name as academy_name,
      c.follow_up_at::text as detail,
      c.follow_up_at as sort_at
    from edra_private.academy_customers c
    join public.academies a on a.id = c.academy_id
    where c.follow_up_at is not null and c.follow_up_at <= now_ts
      and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
      and (p_academy_id is null or a.id = p_academy_id)
  ),
  combined_attention as (
    select kind, academy_id, academy_name, detail, sort_at from missing_qty
    union all
    select kind, academy_id, academy_name, detail, sort_at from overdue_follow_ups
    order by sort_at asc
    limit 10
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'kind', ca.kind,
    'academyId', ca.academy_id,
    'academyName', ca.academy_name,
    'detail', ca.detail
  ) order by ca.sort_at asc), '[]'::jsonb)
  into attention_json
  from combined_attention ca;

  return jsonb_build_object(
    'rangeDays', p_days,
    'timezone', 'Africa/Cairo',
    'periodStartDate', cur_start_date,
    'periodEndDate', cairo_today,
    'previousStartDate', prev_start_date,
    'previousEndDate', prev_end_date - 1,
    'asOf', now_ts,
    'academiesList', academies_list,
    'accounts', accounts_json,
    'studentRecords', students_json,
    'staff', staff_json,
    'academies', academies_json,
    'sessions', sessions_json,
    'assessments', assessments_json,
    'hoursWatched', hours_json,
    'dailyTrend', trend_json,
    'attention', attention_json
  );
end;
$$;

revoke all on function public.admin_overview(uuid, integer) from public, anon, authenticated;
grant execute on function public.admin_overview(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 6. Customers & Billing RPCs.

create function public.admin_list_customers(
  p_search text default '',
  p_status text default 'all',
  p_plan text default 'all',
  p_limit integer default 25,
  p_offset integer default 0
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  now_ts timestamptz := pg_catalog.clock_timestamp();
  cairo_today date := (now_ts at time zone 'Africa/Cairo')::date;
  needle text := lower(btrim(coalesce(p_search, '')));
  total_count bigint;
  items_json jsonb;
  currency_totals_json jsonb;
begin
  perform edra_private.admin_require_read();
  if p_status is null or p_status not in ('all', 'prospect', 'trial', 'active', 'paused', 'churned')
    or p_plan is null or p_plan not in ('all', 'flat_monthly', 'per_student_monthly', 'none', 'missing_quantity')
    or p_limit is null or p_limit not between 1 and 100
    or p_offset is null or p_offset < 0
    or char_length(coalesce(p_search, '')) > 200 then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;

  with base as (
    select
      a.id as academy_id,
      a.name,
      a.slug,
      a.created_at,
      coalesce(c.customer_status, 'prospect') as customer_status,
      c.business_contact_name,
      c.business_contact_phone,
      c.business_contact_email,
      c.follow_up_at,
      edra_private.academy_billing_estimate(a.id, cairo_today) as estimate,
      (
        select count(*) from public.annual_student_records r
        join public.academic_years y on y.id = r.academic_year_id and y.closed_at is null
        where r.academy_id = a.id and r.archived_at is null
      ) as active_students,
      (
        select count(distinct m.user_id) from public.academy_memberships m
        where m.academy_id = a.id and m.suspended_at is null
          and not exists (select 1 from edra_private.dev_accounts da where da.user_id = m.user_id)
      ) as active_staff
    from public.academies a
    left join edra_private.academy_customers c on c.academy_id = a.id
    where not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
  ),
  currency_agg as (
    select
      b.estimate ->> 'currency' as currency,
      coalesce(sum((b.estimate ->> 'monthlyMinor')::bigint) filter (where b.estimate ->> 'status' = 'available'), 0) as total_minor,
      count(*) filter (where b.estimate ->> 'status' = 'available') as estimated_count,
      count(*) filter (where b.estimate ->> 'reason' = 'missing_confirmed_quantity') as missing_quantity_count
    from base b
    where b.estimate ->> 'currency' is not null
    group by b.estimate ->> 'currency'
  ),
  filtered as (
    select b.*
    from base b
    where (needle = ''
        or strpos(lower(b.name), needle) > 0
        or strpos(lower(b.slug), needle) > 0
        or strpos(lower(coalesce(b.business_contact_name, '')), needle) > 0
        or strpos(lower(coalesce(b.business_contact_email, '')), needle) > 0
        or strpos(lower(coalesce(b.business_contact_phone, '')), needle) > 0)
      and (p_status = 'all' or b.customer_status = p_status)
      and (
        p_plan = 'all'
        or (p_plan = 'none' and b.estimate -> 'term' is null)
        or (p_plan = 'missing_quantity' and b.estimate ->> 'reason' = 'missing_confirmed_quantity')
        or (p_plan in ('flat_monthly', 'per_student_monthly') and b.estimate -> 'term' ->> 'planKind' = p_plan)
      )
  ),
  paged as (
    select * from filtered
    order by lower(name), academy_id
    limit p_limit offset p_offset
  )
  select
    (select count(*) from filtered),
    (select coalesce(jsonb_agg(jsonb_build_object(
      'academyId', p.academy_id,
      'name', p.name,
      'slug', p.slug,
      'createdAt', p.created_at,
      'customerStatus', p.customer_status,
      'businessContactName', p.business_contact_name,
      'followUpAt', p.follow_up_at,
      'activeStudents', p.active_students,
      'activeStaff', p.active_staff,
      'estimate', p.estimate
    ) order by lower(p.name), p.academy_id), '[]'::jsonb) from paged p),
    (select coalesce(jsonb_agg(jsonb_build_object(
      'currency', ca.currency,
      'totalMonthlyMinor', ca.total_minor,
      'estimatedAcademyCount', ca.estimated_count,
      'missingQuantityCount', ca.missing_quantity_count
    ) order by ca.currency), '[]'::jsonb) from currency_agg ca)
  into total_count, items_json, currency_totals_json;

  return jsonb_build_object(
    'total', coalesce(total_count, 0),
    'items', coalesce(items_json, '[]'::jsonb),
    'currencyTotals', coalesce(currency_totals_json, '[]'::jsonb),
    'asOfDate', cairo_today
  );
end;
$$;

revoke all on function public.admin_list_customers(text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_customers(text, text, text, integer, integer) to authenticated;

create function public.admin_get_customer(p_academy_id uuid, p_as_of_date date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  now_ts timestamptz := pg_catalog.clock_timestamp();
  cairo_today date := (now_ts at time zone 'Africa/Cairo')::date;
  as_of_date date := coalesce(p_as_of_date, cairo_today);
  acad public.academies%rowtype;
  cust edra_private.academy_customers%rowtype;
  usage_json jsonb;
  terms_json jsonb;
  quantities_json jsonb;
  notes_json jsonb;
  history_json jsonb;
begin
  perform edra_private.admin_require_read();
  select a.* into acad from public.academies a
  where a.id = p_academy_id
    and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id);
  if not found then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;

  select c.* into cust from edra_private.academy_customers c where c.academy_id = p_academy_id;

  select jsonb_build_object(
    'activeStudents', (
      select count(*) from public.annual_student_records r
      join public.academic_years y on y.id = r.academic_year_id and y.closed_at is null
      where r.academy_id = p_academy_id and r.archived_at is null
    ),
    'linkedStudents', (
      select count(distinct sp.user_id) from public.academy_student_profiles sp
      join auth.users u on u.id = sp.user_id and u.deleted_at is null
      where sp.academy_id = p_academy_id and sp.user_id is not null and sp.linked_at is not null
        and not exists (select 1 from edra_private.dev_accounts da where da.user_id = sp.user_id)
    ),
    'staffCount', (
      select count(distinct m.user_id) from public.academy_memberships m
      where m.academy_id = p_academy_id and m.suspended_at is null
        and not exists (select 1 from edra_private.dev_accounts da where da.user_id = m.user_id)
    ),
    'openAcademicYearStart', (
      select y.start_year from public.academic_years y
      where y.academy_id = p_academy_id and y.closed_at is null
      limit 1
    ),
    'sessions30d', (
      select count(*) from public.sessions s
      where s.academy_id = p_academy_id and s.archived_at is null
        and s.started_at >= ((cairo_today - 29)::timestamp at time zone 'Africa/Cairo')
    ),
    'assessmentsTotal', (
      select count(*) from public.exams x where x.academy_id = p_academy_id and x.archived_at is null
    ) + (
      select count(*) from public.assignments asn where asn.academy_id = p_academy_id and asn.state <> 'archived' and asn.archived_at is null
    ),
    'hoursWatched30d', coalesce((
      select round((sum(d.played_seconds) / 3600.0)::numeric, 2)
      from edra_private.content_playback_daily d
      where d.academy_id = p_academy_id and d.day >= cairo_today - 29 and d.day <= cairo_today
    ), 0)
  ) into usage_json;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'planKind', t.plan_kind,
    'currency', t.currency,
    'amountMinor', t.amount_minor,
    'effectiveDate', t.effective_date,
    'note', t.note,
    'createdBy', t.created_by,
    'createdByName', coalesce(p.display_name, p.full_name),
    'createdAt', t.created_at
  ) order by t.effective_date desc, t.created_at desc, t.id desc), '[]'::jsonb)
  into terms_json
  from edra_private.academy_billing_terms t
  left join public.profiles p on p.id = t.created_by
  where t.academy_id = p_academy_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', q.id,
    'quantity', q.quantity,
    'effectiveDate', q.effective_date,
    'operatorId', q.operator_id,
    'operatorName', coalesce(p.display_name, p.full_name),
    'note', q.note,
    'createdAt', q.created_at
  ) order by q.effective_date desc, q.created_at desc, q.id desc), '[]'::jsonb)
  into quantities_json
  from edra_private.academy_billing_quantities q
  left join public.profiles p on p.id = q.operator_id
  where q.academy_id = p_academy_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', n.id,
    'kind', n.kind,
    'body', n.body,
    'dueAt', n.due_at,
    'completedAt', n.completed_at,
    'completedBy', n.completed_by,
    'createdBy', n.created_by,
    'createdByName', coalesce(p.display_name, p.full_name),
    'createdAt', n.created_at
  ) order by n.created_at desc, n.id desc), '[]'::jsonb)
  into notes_json
  from edra_private.academy_customer_notes n
  left join public.profiles p on p.id = n.created_by
  where n.academy_id = p_academy_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id,
    'actorId', e.actor_id,
    'actorName', coalesce(p.display_name, p.full_name),
    'action', e.action,
    'changedFields', e.changed_fields,
    'occurredAt', e.occurred_at
  ) order by e.occurred_at desc, e.id desc), '[]'::jsonb)
  into history_json
  from (
    select * from edra_private.platform_commercial_events ev
    where ev.academy_id = p_academy_id
    order by ev.occurred_at desc, ev.id desc
    limit 100
  ) e
  left join public.profiles p on p.id = e.actor_id;

  return jsonb_build_object(
    'academy', jsonb_build_object(
      'id', acad.id,
      'name', acad.name,
      'slug', acad.slug,
      'icon', acad.icon,
      'subject', acad.subject,
      'createdAt', acad.created_at
    ),
    'customer', jsonb_build_object(
      'status', coalesce(cust.customer_status, 'prospect'),
      'businessContactName', cust.business_contact_name,
      'businessContactPhone', cust.business_contact_phone,
      'businessContactEmail', cust.business_contact_email,
      'followUpAt', cust.follow_up_at,
      'followUpNote', cust.follow_up_note,
      'updatedAt', cust.updated_at
    ),
    'usage', usage_json,
    'currentEstimate', edra_private.academy_billing_estimate(p_academy_id, cairo_today),
    'historicalEstimate', edra_private.academy_billing_estimate(p_academy_id, as_of_date),
    'terms', terms_json,
    'quantities', quantities_json,
    'notes', notes_json,
    'history', history_json,
    'todayCairo', cairo_today
  );
end;
$$;

revoke all on function public.admin_get_customer(uuid, date) from public, anon, authenticated;
grant execute on function public.admin_get_customer(uuid, date) to authenticated;

create function public.admin_update_customer(
  p_academy_id uuid,
  p_status text,
  p_contact_name text default null,
  p_contact_phone text default null,
  p_contact_email text default null,
  p_follow_up_at timestamptz default null,
  p_follow_up_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_row edra_private.platform_admins%rowtype;
  prev edra_private.academy_customers%rowtype;
  had_prev boolean := false;
  v_name text := nullif(btrim(coalesce(p_contact_name, '')), '');
  v_phone text := nullif(btrim(coalesce(p_contact_phone, '')), '');
  v_email text := nullif(btrim(coalesce(p_contact_email, '')), '');
  v_note text := nullif(btrim(coalesce(p_follow_up_note, '')), '');
  changes jsonb := '{}'::jsonb;
begin
  actor_row := edra_private.admin_require_billing_edit();
  if p_status is null or p_status not in ('prospect', 'trial', 'active', 'paused', 'churned')
    or (v_name is not null and char_length(v_name) > 120)
    or (v_phone is not null and char_length(v_phone) > 40)
    or (v_email is not null and char_length(v_email) > 160)
    or (v_note is not null and char_length(v_note) > 500) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;

  if not exists (
    select 1 from public.academies a
    where a.id = p_academy_id
      and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
  ) then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;

  select c.* into prev from edra_private.academy_customers c where c.academy_id = p_academy_id for update;
  had_prev := found;

  if coalesce(prev.customer_status, 'prospect') is distinct from p_status then
    changes := changes || jsonb_build_object('status', jsonb_build_object('before', coalesce(prev.customer_status, 'prospect'), 'after', p_status));
  end if;
  if prev.business_contact_name is distinct from v_name then
    changes := changes || jsonb_build_object('businessContactName', jsonb_build_object('before', prev.business_contact_name, 'after', v_name));
  end if;
  if prev.business_contact_phone is distinct from v_phone then
    changes := changes || jsonb_build_object('businessContactPhone', jsonb_build_object('before', prev.business_contact_phone, 'after', v_phone));
  end if;
  if prev.business_contact_email is distinct from v_email then
    changes := changes || jsonb_build_object('businessContactEmail', jsonb_build_object('before', prev.business_contact_email, 'after', v_email));
  end if;
  if prev.follow_up_at is distinct from p_follow_up_at then
    changes := changes || jsonb_build_object('followUpAt', jsonb_build_object('before', prev.follow_up_at, 'after', p_follow_up_at));
  end if;
  if prev.follow_up_note is distinct from v_note then
    changes := changes || jsonb_build_object('followUpNote', jsonb_build_object('before', prev.follow_up_note, 'after', v_note));
  end if;

  insert into edra_private.academy_customers (
    academy_id, customer_status, business_contact_name, business_contact_phone,
    business_contact_email, follow_up_at, follow_up_note, updated_by, updated_at
  ) values (
    p_academy_id, p_status, v_name, v_phone, v_email, p_follow_up_at, v_note,
    actor_row.user_id, pg_catalog.clock_timestamp()
  )
  on conflict (academy_id) do update set
    customer_status = excluded.customer_status,
    business_contact_name = excluded.business_contact_name,
    business_contact_phone = excluded.business_contact_phone,
    business_contact_email = excluded.business_contact_email,
    follow_up_at = excluded.follow_up_at,
    follow_up_note = excluded.follow_up_note,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;

  if changes <> '{}'::jsonb or not had_prev then
    insert into edra_private.platform_commercial_events (academy_id, actor_id, action, changed_fields)
    values (p_academy_id, actor_row.user_id, 'customer_updated', changes);
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_update_customer(uuid, text, text, text, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.admin_update_customer(uuid, text, text, text, text, timestamptz, text) to authenticated;

create function public.admin_add_customer_note(
  p_academy_id uuid,
  p_kind text,
  p_body text,
  p_due_at timestamptz default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_row edra_private.platform_admins%rowtype;
  v_body text := btrim(coalesce(p_body, ''));
  new_id uuid;
begin
  actor_row := edra_private.admin_require_billing_edit();
  if p_kind is null or p_kind not in ('note', 'follow_up')
    or char_length(v_body) not between 1 and 4000 then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  if not exists (
    select 1 from public.academies a
    where a.id = p_academy_id
      and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
  ) then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;

  insert into edra_private.academy_customer_notes (academy_id, kind, body, due_at, created_by)
  values (p_academy_id, p_kind, v_body, case when p_kind = 'follow_up' then p_due_at else null end, actor_row.user_id)
  returning id into new_id;

  insert into edra_private.platform_commercial_events (academy_id, actor_id, action, changed_fields)
  values (
    p_academy_id,
    actor_row.user_id,
    case when p_kind = 'follow_up' then 'follow_up_added' else 'note_added' end,
    jsonb_build_object(
      'noteId', new_id,
      'kind', p_kind,
      'dueAt', case when p_kind = 'follow_up' then p_due_at else null end
    )
  );

  return jsonb_build_object('id', new_id);
end;
$$;

revoke all on function public.admin_add_customer_note(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_add_customer_note(uuid, text, text, timestamptz) to authenticated;

create function public.admin_complete_customer_follow_up(p_academy_id uuid, p_note_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_row edra_private.platform_admins%rowtype;
  note_row edra_private.academy_customer_notes%rowtype;
begin
  actor_row := edra_private.admin_require_billing_edit();
  select * into note_row from edra_private.academy_customer_notes
  where id = p_note_id and academy_id = p_academy_id and kind = 'follow_up' for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;
  if note_row.completed_at is null then
    update edra_private.academy_customer_notes
    set completed_at = pg_catalog.clock_timestamp(), completed_by = actor_row.user_id
    where id = p_note_id;

    insert into edra_private.platform_commercial_events (academy_id, actor_id, action, changed_fields)
    values (p_academy_id, actor_row.user_id, 'follow_up_completed', jsonb_build_object('noteId', p_note_id));
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_complete_customer_follow_up(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_complete_customer_follow_up(uuid, uuid) to authenticated;

create function public.admin_record_billing_term(
  p_academy_id uuid,
  p_plan_kind text,
  p_currency text,
  p_amount_minor integer,
  p_effective_date date,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_row edra_private.platform_admins%rowtype;
  v_currency text := upper(btrim(coalesce(p_currency, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  new_id uuid;
begin
  actor_row := edra_private.admin_require_billing_edit();
  if p_plan_kind is null or p_plan_kind not in ('flat_monthly', 'per_student_monthly')
    or v_currency !~ '^[A-Z]{3}$'
    or p_amount_minor is null or p_amount_minor < 0
    or p_effective_date is null
    or (v_note is not null and char_length(v_note) > 500) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  if not exists (
    select 1 from public.academies a
    where a.id = p_academy_id
      and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
  ) then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;

  insert into edra_private.academy_billing_terms (
    academy_id, plan_kind, currency, amount_minor, effective_date, note, created_by
  ) values (
    p_academy_id, p_plan_kind, v_currency, p_amount_minor, p_effective_date, v_note, actor_row.user_id
  )
  returning id into new_id;

  insert into edra_private.platform_commercial_events (academy_id, actor_id, action, changed_fields)
  values (
    p_academy_id,
    actor_row.user_id,
    'plan_recorded',
    jsonb_build_object(
      'termId', new_id,
      'planKind', p_plan_kind,
      'currency', v_currency,
      'amountMinor', p_amount_minor,
      'effectiveDate', p_effective_date
    )
  );

  return jsonb_build_object('id', new_id);
end;
$$;

revoke all on function public.admin_record_billing_term(uuid, text, text, integer, date, text) from public, anon, authenticated;
grant execute on function public.admin_record_billing_term(uuid, text, text, integer, date, text) to authenticated;

create function public.admin_confirm_billing_quantity(
  p_academy_id uuid,
  p_quantity integer,
  p_effective_date date,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_row edra_private.platform_admins%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  new_id uuid;
begin
  actor_row := edra_private.admin_require_billing_edit();
  if p_quantity is null or p_quantity < 0
    or p_effective_date is null
    or (v_note is not null and char_length(v_note) > 500) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  if not exists (
    select 1 from public.academies a
    where a.id = p_academy_id
      and not exists (select 1 from edra_private.dev_runs dr where dr.academy_id = a.id)
  ) then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;

  insert into edra_private.academy_billing_quantities (
    academy_id, quantity, effective_date, operator_id, note
  ) values (
    p_academy_id, p_quantity, p_effective_date, actor_row.user_id, v_note
  )
  returning id into new_id;

  insert into edra_private.platform_commercial_events (academy_id, actor_id, action, changed_fields)
  values (
    p_academy_id,
    actor_row.user_id,
    'quantity_confirmed',
    jsonb_build_object(
      'quantityId', new_id,
      'quantity', p_quantity,
      'effectiveDate', p_effective_date,
      'operatorId', actor_row.user_id
    )
  );

  return jsonb_build_object('id', new_id);
end;
$$;

revoke all on function public.admin_confirm_billing_quantity(uuid, integer, date, text) from public, anon, authenticated;
grant execute on function public.admin_confirm_billing_quantity(uuid, integer, date, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 7. Platform access registry listing & audited updates.

create function public.admin_list_access()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  admins_json jsonb;
  events_json jsonb;
begin
  perform edra_private.admin_require_read();

  select coalesce(jsonb_agg(jsonb_build_object(
    'userId', pa.user_id,
    'displayName', coalesce(p.display_name, p.full_name),
    'role', pa.role,
    'canEditCustomersBilling', pa.can_edit_customers_billing,
    'canManageAccess', pa.can_manage_access,
    'revokedAt', pa.revoked_at,
    'createdAt', pa.created_at,
    'updatedAt', pa.updated_at
  ) order by (pa.revoked_at is not null), pa.created_at asc, pa.user_id), '[]'::jsonb)
  into admins_json
  from edra_private.platform_admins pa
  left join public.profiles p on p.id = pa.user_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id,
    'actorId', e.actor_id,
    'actorName', coalesce(ap.display_name, ap.full_name),
    'targetUserId', e.target_user_id,
    'targetName', coalesce(tp.display_name, tp.full_name),
    'action', e.action,
    'changedFields', e.changed_fields,
    'occurredAt', e.occurred_at
  ) order by e.occurred_at desc, e.id desc), '[]'::jsonb)
  into events_json
  from (
    select * from edra_private.platform_access_events ev
    order by ev.occurred_at desc, ev.id desc
    limit 100
  ) e
  left join public.profiles ap on ap.id = e.actor_id
  left join public.profiles tp on tp.id = e.target_user_id;

  return jsonb_build_object('admins', admins_json, 'events', events_json);
end;
$$;

revoke all on function public.admin_list_access() from public, anon, authenticated;
grant execute on function public.admin_list_access() to authenticated;

create function public.admin_grant_platform_access(
  p_target_user_id uuid,
  p_role text,
  p_can_edit_customers_billing boolean,
  p_can_manage_access boolean
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_row edra_private.platform_admins%rowtype;
  prev edra_private.platform_admins%rowtype;
  had_prev boolean := false;
  action_kind text;
  changes jsonb := '{}'::jsonb;
  now_ts timestamptz := pg_catalog.clock_timestamp();
begin
  actor_row := edra_private.admin_require_access_manager();
  if p_target_user_id is null
    or p_role is null or p_role not in ('developer', 'product_manager')
    or p_can_edit_customers_billing is null
    or p_can_manage_access is null then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_target_user_id and u.deleted_at is null)
    or exists (select 1 from edra_private.dev_accounts d where d.user_id = p_target_user_id) then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;

  select pa.* into prev from edra_private.platform_admins pa where pa.user_id = p_target_user_id for update;
  had_prev := found;

  if not had_prev then
    action_kind := 'granted';
    changes := jsonb_build_object(
      'role', jsonb_build_object('before', null, 'after', p_role),
      'canEditCustomersBilling', jsonb_build_object('before', null, 'after', p_can_edit_customers_billing),
      'canManageAccess', jsonb_build_object('before', null, 'after', p_can_manage_access)
    );
  else
    if prev.revoked_at is not null then
      action_kind := 'restored';
      changes := changes || jsonb_build_object('revokedAt', jsonb_build_object('before', prev.revoked_at, 'after', null));
    else
      action_kind := 'updated';
    end if;
    if prev.role is distinct from p_role then
      changes := changes || jsonb_build_object('role', jsonb_build_object('before', prev.role, 'after', p_role));
    end if;
    if prev.can_edit_customers_billing is distinct from p_can_edit_customers_billing then
      changes := changes || jsonb_build_object('canEditCustomersBilling', jsonb_build_object('before', prev.can_edit_customers_billing, 'after', p_can_edit_customers_billing));
    end if;
    if prev.can_manage_access is distinct from p_can_manage_access then
      changes := changes || jsonb_build_object('canManageAccess', jsonb_build_object('before', prev.can_manage_access, 'after', p_can_manage_access));
    end if;
  end if;

  if had_prev and prev.user_id = actor_row.user_id and prev.can_manage_access and not p_can_manage_access then
    if not exists (
      select 1 from edra_private.platform_admins pa
      where pa.user_id <> actor_row.user_id and pa.revoked_at is null and pa.can_manage_access
    ) then
      raise exception using errcode = 'P0001', message = 'last_access_manager';
    end if;
  end if;

  insert into edra_private.platform_admins (
    user_id, role, can_edit_customers_billing, can_manage_access, granted_by, revoked_at, revoked_by, updated_at
  ) values (
    p_target_user_id, p_role, p_can_edit_customers_billing, p_can_manage_access, actor_row.user_id, null, null, now_ts
  )
  on conflict (user_id) do update set
    role = excluded.role,
    can_edit_customers_billing = excluded.can_edit_customers_billing,
    can_manage_access = excluded.can_manage_access,
    granted_by = excluded.granted_by,
    revoked_at = null,
    revoked_by = null,
    updated_at = excluded.updated_at;

  if changes <> '{}'::jsonb then
    insert into edra_private.platform_access_events (actor_id, target_user_id, action, changed_fields)
    values (actor_row.user_id, p_target_user_id, action_kind, changes);
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_grant_platform_access(uuid, text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.admin_grant_platform_access(uuid, text, boolean, boolean) to authenticated;

create function public.admin_revoke_platform_access(p_target_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_row edra_private.platform_admins%rowtype;
  prev edra_private.platform_admins%rowtype;
  now_ts timestamptz := pg_catalog.clock_timestamp();
begin
  actor_row := edra_private.admin_require_access_manager();
  select pa.* into prev from edra_private.platform_admins pa where pa.user_id = p_target_user_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;
  if prev.revoked_at is not null then
    return jsonb_build_object('ok', true);
  end if;
  if prev.can_manage_access and not exists (
    select 1 from edra_private.platform_admins pa
    where pa.user_id <> p_target_user_id and pa.revoked_at is null and pa.can_manage_access
  ) then
    raise exception using errcode = 'P0001', message = 'last_access_manager';
  end if;

  update edra_private.platform_admins
  set revoked_at = now_ts, revoked_by = actor_row.user_id, updated_at = now_ts
  where user_id = p_target_user_id;

  insert into edra_private.platform_access_events (actor_id, target_user_id, action, changed_fields)
  values (
    actor_row.user_id,
    p_target_user_id,
    'revoked',
    jsonb_build_object('revokedAt', jsonb_build_object('before', null, 'after', now_ts))
  );

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_revoke_platform_access(uuid) from public, anon, authenticated;
grant execute on function public.admin_revoke_platform_access(uuid) to authenticated;

commit;
