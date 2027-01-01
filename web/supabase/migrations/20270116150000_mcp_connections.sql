-- AI assistant (MCP) connections, listed under Account so a staff member can see and disconnect them.
-- The grant itself (code, sealed session, access hash) stays in the EDRA_MCP_GRANTS Durable Object; this table only
-- records who connected which assistant to which academy, with what access and until when. The id is the grant id.
--
-- Non-destructive: one new table with own-row RLS. Rows are written by the consent step with the signed-in member's
-- session; the owner may only set revoked_at, which the web's Disconnect does after deleting the grant.

begin;

create table public.mcp_connections (
  id text primary key check (id ~ '^[a-f0-9]{32}$'),
  user_id uuid not null references public.profiles(id) on delete cascade,
  academy_id uuid not null references public.academies(id) on delete cascade,
  client_label text not null check (length(client_label) between 1 and 100),
  scope text not null check (scope in ('edra:lessons:read', 'edra:lessons:read edra:lessons:draft')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (expires_at > created_at)
);
create index mcp_connections_owner on public.mcp_connections(user_id, expires_at desc);

alter table public.mcp_connections enable row level security;

create policy mcp_connections_select_own on public.mcp_connections
  for select to authenticated
  using (user_id = (select auth.uid()));

-- A connection can only be recorded for the caller and an academy where they are an active member.
create policy mcp_connections_insert_own on public.mcp_connections
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.academy_role_for(academy_id) is not null and revoked_at is null);

create policy mcp_connections_update_own on public.mcp_connections
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on table public.mcp_connections from public, anon, authenticated;
grant select, insert on table public.mcp_connections to authenticated;
grant update (revoked_at) on table public.mcp_connections to authenticated;
grant all on table public.mcp_connections to service_role;

commit;
