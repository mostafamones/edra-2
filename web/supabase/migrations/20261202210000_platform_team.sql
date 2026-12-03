-- Internal "Edra Team" academy: every active platform admin is an Admin member, so the existing
-- concerns (staff room, direct and group chats) let developers and product managers message each
-- other from the admin workspace. The academy is never a customer: admin metrics, customer and
-- billing reads skip it, and the staff app does not list or open it.

begin;

alter table public.academies add column platform_team boolean not null default false;
create unique index academies_one_platform_team on public.academies (platform_team) where platform_team;

-- Browser roles may read the flag but never set or clear it; doing so would hide a customer from billing.
create function edra_private.guard_platform_team() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') and (
    (tg_op = 'INSERT' and new.platform_team)
    or (tg_op = 'UPDATE' and new.platform_team is distinct from old.platform_team)
  ) then
    raise exception using errcode = '42501', message = 'not_permitted';
  end if;
  return new;
end $$;
create trigger academies_platform_team_guard before insert or update of platform_team on public.academies
  for each row execute function edra_private.guard_platform_team();

-- Grants or restores an admin's team membership, creating the team on first use; revocation suspends it.
create function edra_private.sync_platform_team(p_user_id uuid, p_granted_by uuid, p_revoked_at timestamptz, p_revoked_by uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare team uuid;
begin
  select id into team from public.academies where platform_team;
  if team is null then
    if p_revoked_at is not null then return; end if;
    insert into public.academies (name, slug, icon, subject, created_by, platform_team)
      values ('Edra Team', 'edra-team-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10), 'code', 'Platform', p_user_id, true)
      returning id into team;
  end if;
  if p_revoked_at is null then
    insert into public.academy_memberships (academy_id, user_id, role, created_by)
      values (team, p_user_id, 'admin', coalesce(p_granted_by, p_user_id))
      on conflict (academy_id, user_id) do update set suspended_at = null, suspended_by = null
      where public.academy_memberships.suspended_at is not null;
  else
    update public.academy_memberships
      set suspended_at = p_revoked_at, suspended_by = p_revoked_by
      where academy_id = team and user_id = p_user_id and suspended_at is null and role <> 'owner';
  end if;
end $$;

create function edra_private.platform_admin_team_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform edra_private.sync_platform_team(new.user_id, new.granted_by, new.revoked_at, new.revoked_by);
  return null;
end $$;
create trigger platform_admins_team_membership after insert or update of revoked_at on edra_private.platform_admins
  for each row execute function edra_private.platform_admin_team_membership();

revoke all on function edra_private.guard_platform_team(), edra_private.sync_platform_team(uuid, uuid, timestamptz, uuid),
  edra_private.platform_admin_team_membership() from public, anon, authenticated;

-- Existing admins, earliest first so the first grant founds the team.
select edra_private.sync_platform_team(p.user_id, p.granted_by, p.revoked_at, p.revoked_by)
from edra_private.platform_admins p order by p.created_at, p.user_id;

-- Synthetic developer academies and the internal team stay out of every admin metric and customer read.
create function edra_private.admin_hidden_academy(p_academy_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from edra_private.dev_runs dr where dr.academy_id = p_academy_id)
    or exists (select 1 from public.academies a where a.id = p_academy_id and a.platform_team);
$$;
revoke all on function edra_private.admin_hidden_academy(uuid) from public, anon, authenticated;

-- A revoked admin's suspended team membership is not a staff suspension to explain in the staff app.
create or replace function public.own_suspended_staff_academies()
returns table (id uuid, name text, slug text, icon text)
language sql stable security definer set search_path = '' as $$
  select a.id, a.name, a.slug, a.icon
  from public.academy_memberships m
  join public.academies a on a.id = m.academy_id
  where m.user_id = auth.uid() and m.suspended_at is not null and not a.platform_team and edra_auth.session_allowed()
  order by a.name, a.id;
$$;

-- The admin reads below are their latest definitions, using admin_hidden_academy for the exclusion.

create or replace function public.admin_add_customer_note(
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
      and not edra_private.admin_hidden_academy(a.id)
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

create or replace function public.admin_confirm_billing_quantity(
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
      and not edra_private.admin_hidden_academy(a.id)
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

create or replace function public.admin_get_customer(p_academy_id uuid, p_as_of_date date default null)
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
    and not edra_private.admin_hidden_academy(a.id);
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
    'studentRateMinor', t.student_rate_minor,
    'monthlyFees', t.monthly_fees,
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
    'charges', (
      select coalesce(jsonb_agg(e.changed_fields || jsonb_build_object(
        'id', e.id,
        'recordedAt', e.occurred_at,
        'actorName', coalesce(p.display_name, p.full_name)
      ) order by e.changed_fields ->> 'effectiveDate' desc, e.id desc), '[]'::jsonb)
      from edra_private.platform_commercial_events e
      left join public.profiles p on p.id = e.actor_id
      where e.academy_id = p_academy_id and e.action = 'charge_recorded'
    ),
    'todayCairo', cairo_today
  );
end;
$$;

create or replace function public.admin_list_customers(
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
    or p_plan is null or p_plan not in ('all', 'flat_monthly', 'per_student_monthly', 'combined_monthly', 'none', 'missing_quantity')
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
    where not edra_private.admin_hidden_academy(a.id)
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
        or (p_plan = 'none' and b.estimate ->> 'term' is null)
        or (p_plan = 'missing_quantity' and b.estimate ->> 'reason' = 'missing_confirmed_quantity')
        or (p_plan in ('flat_monthly', 'per_student_monthly', 'combined_monthly') and b.estimate -> 'term' ->> 'planKind' = p_plan)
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

create or replace function public.admin_live_users(p_academy_id uuid default null)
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
        and not edra_private.admin_hidden_academy(a.id)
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
    and (p.academy_id is null or not edra_private.admin_hidden_academy(p.academy_id))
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

create or replace function public.admin_overview(p_academy_id uuid default null, p_days integer default 30)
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
        and not edra_private.admin_hidden_academy(a.id)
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
  where not edra_private.admin_hidden_academy(a.id);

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
    and not edra_private.admin_hidden_academy(a.id)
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
    and not edra_private.admin_hidden_academy(a.id)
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
  where not edra_private.admin_hidden_academy(a.id)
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
    and not edra_private.admin_hidden_academy(a.id)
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
      and not edra_private.admin_hidden_academy(a.id)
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
      and not edra_private.admin_hidden_academy(a.id)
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
    where not edra_private.admin_hidden_academy(d.academy_id)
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
      and not edra_private.admin_hidden_academy(a.id)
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
      and not edra_private.admin_hidden_academy(a.id)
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
      and not edra_private.admin_hidden_academy(r.academy_id)
      and (p_academy_id is null or r.academy_id = p_academy_id)
    group by 1
  ),
  d_sessions as (
    select (s.started_at at time zone 'Africa/Cairo')::date as d, count(*) as c
    from public.sessions s
    where s.archived_at is null
      and s.started_at >= cur_start_ts and s.started_at < cur_end_ts
      and not edra_private.admin_hidden_academy(s.academy_id)
      and (p_academy_id is null or s.academy_id = p_academy_id)
    group by 1
  ),
  d_hours as (
    select p.day as d, round((sum(p.played_seconds) / 3600.0)::numeric, 2) as h
    from edra_private.content_playback_daily p
    where p.day >= cur_start_date and p.day < cur_end_date
      and not edra_private.admin_hidden_academy(p.academy_id)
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
    where not edra_private.admin_hidden_academy(a.id)
      and (p_academy_id is null or a.id = p_academy_id)
      and t.plan_kind in ('per_student_monthly', 'combined_monthly')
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
      and not edra_private.admin_hidden_academy(a.id)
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

create or replace function public.admin_record_billing_charge(
  p_academy_id uuid,
  p_kind text,
  p_label text,
  p_currency text,
  p_amount_minor integer,
  p_effective_date date,
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_row edra_private.platform_admins%rowtype;
  new_id bigint;
  charge jsonb;
begin
  actor_row := edra_private.admin_require_billing_edit();
  if p_kind is null or p_kind not in ('fee', 'order')
    or coalesce(char_length(btrim(p_label)), 0) not between 1 and 100
    or coalesce(p_currency, '') !~ '^[A-Z]{3}$'
    or p_amount_minor is null or p_amount_minor not between 1 and 2000000000
    or p_effective_date is null or p_request_id is null then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  if not exists (
    select 1 from public.academies a where a.id = p_academy_id
      and not edra_private.admin_hidden_academy(a.id)
  ) then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;

  charge := jsonb_build_object(
    'kind', p_kind, 'label', btrim(p_label), 'currency', p_currency,
    'amountMinor', p_amount_minor, 'effectiveDate', p_effective_date, 'requestId', p_request_id
  );
  insert into edra_private.platform_commercial_events (academy_id, actor_id, action, changed_fields)
  values (p_academy_id, actor_row.user_id, 'charge_recorded', charge)
  on conflict (academy_id, (changed_fields ->> 'requestId')) where action = 'charge_recorded' do nothing
  returning id into new_id;

  if new_id is null then
    select id into new_id from edra_private.platform_commercial_events
    where academy_id = p_academy_id and action = 'charge_recorded'
      and changed_fields ->> 'requestId' = p_request_id::text
      and changed_fields = charge and actor_id = actor_row.user_id;
    if new_id is null then
      raise exception using errcode = 'P0001', message = 'validation';
    end if;
  end if;

  return jsonb_build_object('id', new_id);
end;
$$;

create or replace function public.admin_record_billing_term(
  p_academy_id uuid,
  p_plan_kind text,
  p_currency text,
  p_amount_minor integer,
  p_effective_date date,
  p_note text,
  p_student_rate_minor integer,
  p_monthly_fees jsonb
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
  if p_plan_kind is null or p_plan_kind not in ('flat_monthly', 'per_student_monthly', 'combined_monthly')
    or v_currency !~ '^[A-Z]{3}$'
    or p_amount_minor is null or p_amount_minor < 0
    or p_amount_minor > 2000000000
    or ((p_plan_kind = 'combined_monthly') <> (p_student_rate_minor is not null))
    or (p_student_rate_minor is not null and p_student_rate_minor not between 0 and 2000000000)
    or jsonb_typeof(p_monthly_fees) is distinct from 'array'
    or p_effective_date is null
    or (v_note is not null and char_length(v_note) > 500) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  if jsonb_array_length(p_monthly_fees) > 20 or exists (
    select 1 from jsonb_array_elements(p_monthly_fees) fee
    where jsonb_typeof(fee -> 'label') is distinct from 'string'
      or char_length(btrim(fee ->> 'label')) not between 1 and 100
      or jsonb_typeof(fee -> 'amountMinor') is distinct from 'number'
      or coalesce(fee ->> 'amountMinor', '') !~ '^[0-9]{1,10}$'
      or case when fee ->> 'amountMinor' ~ '^[0-9]{1,10}$'
        then (fee ->> 'amountMinor')::bigint > 2000000000 else false end
  ) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  if not exists (
    select 1 from public.academies a
    where a.id = p_academy_id
      and not edra_private.admin_hidden_academy(a.id)
  ) then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;

  insert into edra_private.academy_billing_terms (
    academy_id, plan_kind, currency, amount_minor, effective_date, note, created_by, student_rate_minor, monthly_fees
  ) values (
    p_academy_id, p_plan_kind, v_currency, p_amount_minor, p_effective_date, v_note, actor_row.user_id, p_student_rate_minor, p_monthly_fees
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
      'studentRateMinor', p_student_rate_minor,
      'monthlyFees', p_monthly_fees,
      'effectiveDate', p_effective_date
    )
  );

  return jsonb_build_object('id', new_id);
end;
$$;

create or replace function public.admin_update_customer(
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
      and not edra_private.admin_hidden_academy(a.id)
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

commit;
