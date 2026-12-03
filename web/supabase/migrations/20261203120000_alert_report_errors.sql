-- Reports carry the visible alert text, the browser's last server-function failure, the
-- server-side error that production redacts from the browser, and the browser's online state.
alter table edra_private.alert_reports
  add column message text check (char_length(message) <= 500),
  add column client_error text check (char_length(client_error) <= 500),
  add column server_error text check (char_length(server_error) <= 2000),
  add column online boolean;

drop function public.record_alert_report(uuid, text, text);

create function public.record_alert_report(
  p_id uuid,
  p_route text,
  p_source text,
  p_message text default null,
  p_client_error text default null,
  p_server_error text default null,
  p_online boolean default null
)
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

  insert into edra_private.alert_reports (reporter_id, id, route, source, message, client_error, server_error, online)
  values (actor, p_id, p_route, p_source, p_message, p_client_error, p_server_error, p_online);
end;
$$;

drop function public.admin_alert_reports(integer, integer);

create function public.admin_alert_reports(p_limit integer, p_offset integer)
returns table (
  id uuid,
  route text,
  source text,
  message text,
  client_error text,
  server_error text,
  online boolean,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform edra_private.admin_require_read();
  return query
    select r.id, r.route, r.source, r.message, r.client_error, r.server_error, r.online, r.created_at
    from edra_private.alert_reports r
    order by r.created_at desc, r.id desc, r.reporter_id desc
    limit least(greatest(p_limit, 1), 101)
    offset greatest(p_offset, 0);
end;
$$;

revoke all on function
  public.record_alert_report(uuid, text, text, text, text, text, boolean),
  public.admin_alert_reports(integer, integer)
  from public, anon, authenticated;
grant execute on function
  public.record_alert_report(uuid, text, text, text, text, text, boolean),
  public.admin_alert_reports(integer, integer)
  to authenticated;
