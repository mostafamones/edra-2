-- AI assistant connections now cover every academy where the member is staff, so a new record has no academy.
-- Each MCP request rechecks current memberships; the record only lists and disconnects the connection.
--
-- Non-destructive: academy_id becomes optional and the insert policy accepts a record without one. Existing records
-- keep their academy.

begin;

alter table public.mcp_connections alter column academy_id drop not null;

drop policy mcp_connections_insert_own on public.mcp_connections;
create policy mcp_connections_insert_own on public.mcp_connections
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (academy_id is null or public.academy_role_for(academy_id) is not null) and revoked_at is null);

commit;
