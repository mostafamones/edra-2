-- Per-academy activity for the admin overview leaderboard, for every range the page switches between
-- without refetching. Windows match the overview series: 24h is rolling, 7d/30d/90d are Cairo days
-- ending today; playback is per Cairo day, so its 24h value is today.

begin;

create function public.admin_academy_activity()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  now_ts timestamptz := pg_catalog.clock_timestamp();
  cairo_today date := (now_ts at time zone 'Africa/Cairo')::date;
  d7_ts timestamptz := ((cairo_today - 6)::timestamp at time zone 'Africa/Cairo');
  d30_ts timestamptz := ((cairo_today - 29)::timestamp at time zone 'Africa/Cairo');
  d90_ts timestamptz := ((cairo_today - 89)::timestamp at time zone 'Africa/Cairo');
begin
  perform edra_private.admin_require_read();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'academyId', a.id,
      'name', a.name,
      'students', (
        select count(*) from public.annual_student_records r
        join public.academic_years y on y.id = r.academic_year_id and y.closed_at is null
        where r.academy_id = a.id and r.archived_at is null
      ),
      'staff', (
        select count(distinct m.user_id) from public.academy_memberships m
        where m.academy_id = a.id and m.suspended_at is null
          and not exists (select 1 from edra_private.dev_accounts da where da.user_id = m.user_id)
      ),
      'sessions', (
        select jsonb_build_object(
          'd1', count(*) filter (where s.started_at >= now_ts - interval '24 hours'),
          'd7', count(*) filter (where s.started_at >= d7_ts),
          'd30', count(*) filter (where s.started_at >= d30_ts),
          'd90', count(*)
        )
        from public.sessions s
        where s.academy_id = a.id and s.archived_at is null and s.started_at >= least(d90_ts, now_ts - interval '24 hours')
      ),
      'hours', (
        select jsonb_build_object(
          'd1', round((coalesce(sum(p.played_seconds) filter (where p.day = cairo_today), 0) / 3600.0)::numeric, 2),
          'd7', round((coalesce(sum(p.played_seconds) filter (where p.day >= cairo_today - 6), 0) / 3600.0)::numeric, 2),
          'd30', round((coalesce(sum(p.played_seconds) filter (where p.day >= cairo_today - 29), 0) / 3600.0)::numeric, 2),
          'd90', round((coalesce(sum(p.played_seconds), 0) / 3600.0)::numeric, 2)
        )
        from edra_private.content_playback_daily p
        where p.academy_id = a.id and p.day >= cairo_today - 89
      ),
      'lastSessionAt', (
        select max(s.started_at) from public.sessions s where s.academy_id = a.id and s.archived_at is null
      )
    ) order by lower(a.name), a.id), '[]'::jsonb)
    from public.academies a
    where not edra_private.admin_hidden_academy(a.id)
  );
end;
$$;

revoke all on function public.admin_academy_activity() from public, anon, authenticated;
grant execute on function public.admin_academy_activity() to authenticated;

commit;
