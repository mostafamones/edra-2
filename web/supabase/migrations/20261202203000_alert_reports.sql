create table edra_private.alert_reports (
  reporter_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  route text not null check (char_length(route) <= 256 and route ~ '^(__root__|/[a-zA-Z0-9_/$.-]*)$'),
  source text not null check (char_length(source) <= 160 and source ~ '^[a-z0-9/-]+$'),
  created_at timestamptz not null default now(),
  primary key (reporter_id, id)
);

create index alert_reports_recent_idx on edra_private.alert_reports (created_at desc, id desc, reporter_id desc);
create index alert_reports_reporter_recent_idx on edra_private.alert_reports (reporter_id, created_at desc);

alter table edra_private.alert_reports enable row level security;
revoke all on edra_private.alert_reports from public, anon, authenticated, service_role;

create function public.record_alert_report(p_id uuid, p_route text, p_source text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or not edra_auth.session_allowed() then
    raise exception using errcode = 'P0001', message = 'unauthenticated';
  end if;

  -- Serialize submissions from the same account so concurrent retries also respect the cap.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('alert-report:' || actor::text, 0));
  if exists (
    select 1 from edra_private.alert_reports r where r.reporter_id = actor and r.id = p_id
  ) then
    return;
  end if;
  if (
    select count(*) from edra_private.alert_reports r
    where r.reporter_id = actor and r.created_at > now() - interval '1 hour'
  ) >= 10 then
    raise exception using errcode = 'P0001', message = 'rate_limited';
  end if;

  insert into edra_private.alert_reports (reporter_id, id, route, source)
  values (actor, p_id, p_route, p_source);
end;
$$;

create function public.admin_alert_reports(p_limit integer, p_offset integer)
returns table (id uuid, route text, source text, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform edra_private.admin_require_read();
  return query
    select r.id, r.route, r.source, r.created_at
    from edra_private.alert_reports r
    order by r.created_at desc, r.id desc, r.reporter_id desc
    limit least(greatest(p_limit, 1), 101)
    offset greatest(p_offset, 0);
end;
$$;

revoke all on function public.record_alert_report(uuid, text, text), public.admin_alert_reports(integer, integer)
  from public, anon, authenticated;
grant execute on function public.record_alert_report(uuid, text, text), public.admin_alert_reports(integer, integer)
  to authenticated;
