-- Adds MRR to the overview series: the summed monthly billing estimate per currency today and as of
-- 1, 7, 30 and 90 Cairo days ago, so the range switch can compare MRR without refetching.
-- Only academies whose estimate is available (a plan, plus a confirmed quantity when per student) count.

begin;

create or replace function public.admin_overview_series(p_academy_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  now_ts timestamptz := pg_catalog.clock_timestamp();
  cairo_today date := (now_ts at time zone 'Africa/Cairo')::date;
  day_start date := cairo_today - 179;
  day_start_ts timestamptz := (day_start::timestamp at time zone 'Africa/Cairo');
  hour_start_ts timestamptz := date_trunc('hour', now_ts) - interval '47 hours';
  from_ts timestamptz := least(day_start_ts, hour_start_ts);
  daily_json jsonb;
  hourly_json jsonb;
  active_json jsonb;
  mrr_json jsonb;
begin
  perform edra_private.admin_require_read();
  if p_academy_id is not null and (
    edra_private.admin_hidden_academy(p_academy_id)
    or not exists (select 1 from public.academies a where a.id = p_academy_id)
  ) then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;

  with people as (
    select u.id, u.created_at, u.last_sign_in_at
    from auth.users u
    where u.deleted_at is null
      and not exists (select 1 from edra_private.dev_accounts da where da.user_id = u.id)
      and (p_academy_id is null or exists (
        select 1 from public.academy_memberships m where m.academy_id = p_academy_id and m.user_id = u.id and m.suspended_at is null
      ) or exists (
        select 1 from public.academy_student_profiles sp where sp.academy_id = p_academy_id and sp.user_id = u.id and sp.linked_at is not null
      ))
  ),
  events as (
    select 'accounts'::text as k, p.created_at as at from people p where p.created_at >= from_ts
    union all
    select 'academies', a.created_at from public.academies a
    where a.created_at >= from_ts and not edra_private.admin_hidden_academy(a.id)
      and (p_academy_id is null or a.id = p_academy_id)
    union all
    select 'studentRecords', r.created_at from public.annual_student_records r
    join public.academic_years y on y.id = r.academic_year_id and y.closed_at is null
    where r.archived_at is null and r.created_at >= from_ts and not edra_private.admin_hidden_academy(r.academy_id)
      and (p_academy_id is null or r.academy_id = p_academy_id)
    union all
    select 'sessions', s.started_at from public.sessions s
    where s.archived_at is null and s.started_at >= from_ts and not edra_private.admin_hidden_academy(s.academy_id)
      and (p_academy_id is null or s.academy_id = p_academy_id)
    union all
    select 'assessments', x.created_at from public.exams x
    where x.archived_at is null and x.created_at >= from_ts and not edra_private.admin_hidden_academy(x.academy_id)
      and (p_academy_id is null or x.academy_id = p_academy_id)
    union all
    select 'assessments', asn.created_at from public.assignments asn
    where asn.state <> 'archived' and asn.archived_at is null and asn.created_at >= from_ts
      and not edra_private.admin_hidden_academy(asn.academy_id)
      and (p_academy_id is null or asn.academy_id = p_academy_id)
  ),
  by_day as (
    select (e.at at time zone 'Africa/Cairo')::date as d,
      count(*) filter (where e.k = 'accounts') as accounts,
      count(*) filter (where e.k = 'academies') as academies,
      count(*) filter (where e.k = 'studentRecords') as student_records,
      count(*) filter (where e.k = 'sessions') as sessions,
      count(*) filter (where e.k = 'assessments') as assessments
    from events e where e.at >= day_start_ts group by 1
  ),
  by_hour as (
    select date_trunc('hour', e.at) as h,
      count(*) filter (where e.k = 'accounts') as accounts,
      count(*) filter (where e.k = 'academies') as academies,
      count(*) filter (where e.k = 'studentRecords') as student_records,
      count(*) filter (where e.k = 'sessions') as sessions,
      count(*) filter (where e.k = 'assessments') as assessments
    from events e where e.at >= hour_start_ts group by 1
  ),
  playback as (
    select pd.day as d, round((sum(pd.played_seconds) / 3600.0)::numeric, 2) as hours
    from edra_private.content_playback_daily pd
    where pd.day >= day_start and not edra_private.admin_hidden_academy(pd.academy_id)
      and (p_academy_id is null or pd.academy_id = p_academy_id)
    group by 1
  ),
  last_active as (
    select greatest(p.last_sign_in_at, (select max(s.updated_at) from auth.sessions s where s.user_id = p.id)) as at
    from people p
  )
  select
    (select coalesce(jsonb_agg(jsonb_build_object(
      'date', g.d,
      'accounts', coalesce(b.accounts, 0),
      'academies', coalesce(b.academies, 0),
      'studentRecords', coalesce(b.student_records, 0),
      'sessions', coalesce(b.sessions, 0),
      'assessments', coalesce(b.assessments, 0),
      'hoursWatched', coalesce(pb.hours, 0)
    ) order by g.d), '[]'::jsonb)
    from (select generate_series(day_start, cairo_today, interval '1 day')::date as d) g
    left join by_day b on b.d = g.d
    left join playback pb on pb.d = g.d),
    (select coalesce(jsonb_agg(jsonb_build_object(
      'hour', g.h,
      'accounts', coalesce(b.accounts, 0),
      'academies', coalesce(b.academies, 0),
      'studentRecords', coalesce(b.student_records, 0),
      'sessions', coalesce(b.sessions, 0),
      'assessments', coalesce(b.assessments, 0)
    ) order by g.h), '[]'::jsonb)
    from (select generate_series(hour_start_ts, date_trunc('hour', now_ts), interval '1 hour') as h) g
    left join by_hour b on b.h = g.h),
    (select jsonb_build_object(
      'd1', count(*) filter (where la.at >= now_ts - interval '1 day'),
      'd7', count(*) filter (where la.at >= now_ts - interval '7 days'),
      'd30', count(*) filter (where la.at >= now_ts - interval '30 days'),
      'd90', count(*) filter (where la.at >= now_ts - interval '90 days'),
      'total', count(*)
    ) from last_active la)
  into daily_json, hourly_json, active_json;

  select coalesce(jsonb_agg(jsonb_build_object(
    'currency', m.currency,
    'now', m.now_minor, 'd1', m.d1, 'd7', m.d7, 'd30', m.d30, 'd90', m.d90,
    'academies', m.academies
  ) order by m.academies desc, m.currency), '[]'::jsonb)
  into mrr_json
  from (
    select est ->> 'currency' as currency,
      coalesce(sum((est ->> 'monthlyMinor')::bigint) filter (where w.n = 0), 0) as now_minor,
      coalesce(sum((est ->> 'monthlyMinor')::bigint) filter (where w.n = 1), 0) as d1,
      coalesce(sum((est ->> 'monthlyMinor')::bigint) filter (where w.n = 7), 0) as d7,
      coalesce(sum((est ->> 'monthlyMinor')::bigint) filter (where w.n = 30), 0) as d30,
      coalesce(sum((est ->> 'monthlyMinor')::bigint) filter (where w.n = 90), 0) as d90,
      count(*) filter (where w.n = 0) as academies
    from public.academies a
    cross join (values (0), (1), (7), (30), (90)) w(n)
    cross join lateral edra_private.academy_billing_estimate(a.id, cairo_today - w.n) est
    where not edra_private.admin_hidden_academy(a.id)
      and (p_academy_id is null or a.id = p_academy_id)
      and est ->> 'status' = 'available'
    group by 1
  ) m;

  return jsonb_build_object(
    'asOf', now_ts,
    'today', cairo_today,
    'daily', daily_json,
    'hourly', hourly_json,
    'activeAccounts', active_json,
    'mrr', mrr_json
  );
end;
$$;

revoke all on function public.admin_overview_series(uuid) from public, anon, authenticated;
grant execute on function public.admin_overview_series(uuid) to authenticated;

commit;
