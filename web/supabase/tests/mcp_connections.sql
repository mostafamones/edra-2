-- AI assistant (MCP) connection records: grants, own-row reads, inserts only for the caller and either no academy
-- (all academies) or one they belong to, and owner-only revocation through the revoked_at column. Rolled back; any failed check aborts.
-- Run with `npm run test:db` against the disposable GitHub Actions database (see docs/engineering.md).

begin;

create function pg_temp.check(condition boolean, message text) returns void language plpgsql as $$
begin
  if condition is not true then raise exception 'FAILED: %', message; end if;
end;
$$;

create function pg_temp.fails(statement text) returns boolean language plpgsql as $$
begin
  execute statement;
  return false;
exception when others then
  return true;
end;
$$;

create function pg_temp.act(account uuid, session_id uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', account, 'role', 'authenticated', 'session_id', session_id,
    'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', 1)))::text, true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('edra.verified_session', '', true);
end;
$$;

do $$ begin
  perform pg_temp.check(
    has_table_privilege('authenticated', 'public.mcp_connections', 'select')
    and has_table_privilege('authenticated', 'public.mcp_connections', 'insert')
    and not has_table_privilege('authenticated', 'public.mcp_connections', 'delete')
    and has_column_privilege('authenticated', 'public.mcp_connections', 'revoked_at', 'update')
    and not has_column_privilege('authenticated', 'public.mcp_connections', 'expires_at', 'update')
    and not has_column_privilege('authenticated', 'public.mcp_connections', 'user_id', 'update')
    and not has_table_privilege('anon', 'public.mcp_connections', 'select'),
    'mcp connection grants');
  perform pg_temp.check(edra_private.quota_limit('api:mcp') = 120, 'assistant requests have their own quota bucket');
end $$;

insert into auth.users (id, phone, phone_confirmed_at, raw_user_meta_data) values
  ('e1111111-1111-4111-8111-111111111111', '201290000101', now(), '{"full_name":"Owner"}'),
  ('e2222222-2222-4222-8222-222222222222', '201290000102', now(), '{"full_name":"Other"}');
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('e3111111-1111-4111-8111-111111111111', 'e1111111-1111-4111-8111-111111111111', now(), now()),
  ('e3222222-2222-4222-8222-222222222222', 'e2222222-2222-4222-8222-222222222222', now(), now());
insert into public.academies (id, name, slug, icon, subject, created_by) values
  ('e4444444-4444-4444-8444-444444444444', 'MCP Academy', 'mcp-academy', 'school', 'Mathematics', 'e1111111-1111-4111-8111-111111111111'),
  ('e5555555-5555-4555-8555-555555555555', 'Other Academy', 'mcp-other-academy', 'school', 'Science', 'e2222222-2222-4222-8222-222222222222');
insert into public.academy_memberships (academy_id, user_id, role, created_by) values
  ('e4444444-4444-4444-8444-444444444444', 'e1111111-1111-4111-8111-111111111111', 'owner', 'e1111111-1111-4111-8111-111111111111'),
  ('e5555555-5555-4555-8555-555555555555', 'e2222222-2222-4222-8222-222222222222', 'owner', 'e2222222-2222-4222-8222-222222222222');

grant usage on schema public, auth to authenticated;
set local role authenticated;

do $$
declare rows integer;
begin
  perform pg_temp.act('e1111111-1111-4111-8111-111111111111', 'e3111111-1111-4111-8111-111111111111');
  insert into public.mcp_connections (id, user_id, academy_id, client_label, scope, expires_at)
    values (repeat('a', 32), auth.uid(), 'e4444444-4444-4444-8444-444444444444', 'ChatGPT', 'edra:lessons:read', now() + interval '1 hour');
  perform pg_temp.check((select count(*) = 1 from public.mcp_connections), 'owner reads own connection');
  insert into public.mcp_connections (id, user_id, academy_id, client_label, scope, expires_at)
    values (repeat('e', 32), auth.uid(), null, 'ChatGPT', 'edra:lessons:read', now() + interval '1 hour');
  perform pg_temp.check((select count(*) = 2 from public.mcp_connections), 'an all-academies connection has no academy');
  perform pg_temp.check(pg_temp.fails(format($s$ insert into public.mcp_connections (id, user_id, academy_id, client_label, scope, expires_at)
    values (%L, %L, %L, 'ChatGPT', 'edra:lessons:read', now() + interval '1 hour') $s$, repeat('b', 32), 'e2222222-2222-4222-8222-222222222222', 'e4444444-4444-4444-8444-444444444444')), 'cannot record for another person');
  perform pg_temp.check(pg_temp.fails(format($s$ insert into public.mcp_connections (id, user_id, academy_id, client_label, scope, expires_at)
    values (%L, auth.uid(), %L, 'ChatGPT', 'edra:lessons:read', now() + interval '1 hour') $s$, repeat('c', 32), 'e5555555-5555-4555-8555-555555555555')), 'cannot record for another academy');
  perform pg_temp.check(pg_temp.fails(format($s$ insert into public.mcp_connections (id, user_id, academy_id, client_label, scope, expires_at)
    values (%L, auth.uid(), %L, 'ChatGPT', 'admin', now() + interval '1 hour') $s$, repeat('d', 32), 'e4444444-4444-4444-8444-444444444444')), 'unknown scope rejected');
  perform pg_temp.check(pg_temp.fails($s$ update public.mcp_connections set expires_at = now() + interval '1 year' $s$), 'expiry is not writable');
  update public.mcp_connections set revoked_at = now() where id = repeat('a', 32);
  get diagnostics rows = row_count;
  perform pg_temp.check(rows = 1, 'owner revokes own connection');

  perform pg_temp.act('e2222222-2222-4222-8222-222222222222', 'e3222222-2222-4222-8222-222222222222');
  perform pg_temp.check((select count(*) = 0 from public.mcp_connections), 'another person sees no connections');
  update public.mcp_connections set revoked_at = null where id = repeat('a', 32);
  get diagnostics rows = row_count;
  perform pg_temp.check(rows = 0, 'another person cannot change a connection');
end $$;

rollback;
