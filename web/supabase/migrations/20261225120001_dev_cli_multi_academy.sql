-- Developer data CLI: one terminal grant covering several registered ready academies of the same developer
-- (docs/technical/dev-data-cli.md, docs/product/domains/development-tools.md "Agent data editing").
--
-- A browser consent may now select up to 20 of the developer's ready runs. It opens one grant row per run: the first
-- is the family's primary row (parent_id null, its id is the CLI credential's grant ID) and the others point to it
-- through parent_id. Every row of a family shares the developer, project, bound Auth session, callback, PKCE
-- challenge, code hash, token hash and expiry; each row has its own run and its own access token sealed by the
-- server for that row. Each row is still checked on its own by dev_cli_grant_live, so the existing scoped operations
-- (which take a row ID and the token hash) and their per-run checks are unchanged: the local server resolves the
-- row of the academy each request names and passes that row's ID.
--
-- * dev_cli_grant_open_runs: records a consent for one or more runs, all-or-nothing.
-- * dev_cli_grant_exchange: redeems the primary row's code once and issues the token hash to the whole family.
-- * dev_cli_grant_members: the live rows of a presented credential (one per academy that is still available).
-- * dev_cli_grant_revoke: ends every row of the family.
-- * dev_cli_replay: a key used in one run is refused in another run instead of replaying the other run's receipt.
--
-- Existing single-run grants are families of one; dev_cli_grant_open keeps working unchanged.
begin;

alter table edra_private.dev_cli_grants
  add column parent_id uuid references edra_private.dev_cli_grants (id),
  add constraint dev_cli_grants_parent_shape check (parent_id is distinct from id);

-- Rows of one family share the token hash, so the hash is unique among primary rows only.
alter table edra_private.dev_cli_grants drop constraint dev_cli_grants_token_hash_key;
create unique index dev_cli_grants_primary_token_idx on edra_private.dev_cli_grants (token_hash) where parent_id is null;
create unique index dev_cli_grants_family_run_idx on edra_private.dev_cli_grants (coalesce(parent_id, id), run_id);
create index dev_cli_grants_parent_idx on edra_private.dev_cli_grants (parent_id) where parent_id is not null;

-- Records browser consent for one or more runs: an unexchanged code valid for two minutes. p_runs is
-- [{grant_id, run_id, sealed_token}] in the developer's order; its first entry is the primary row and must use
-- p_grant_id. Every run must be ready, the developer's and in the configured project. Returns opened or the refusal.
create function public.dev_cli_grant_open_runs(
  p_grant_id uuid, p_developer_id uuid, p_project_ref text, p_session_id uuid, p_redirect_uri text,
  p_code_challenge text, p_code_hash text, p_runs jsonb, p_expires_at timestamptz
) returns text language plpgsql security definer set search_path = '' as $$
declare
  entries jsonb;
  entry jsonb;
  idx integer := 0;
begin
  if p_grant_id is null or p_runs is null or jsonb_typeof(p_runs) <> 'array' or jsonb_array_length(p_runs) not between 1 and 20
    or exists (select 1 from jsonb_array_elements(p_runs) e where jsonb_typeof(e) <> 'object'
      or jsonb_typeof(e->'grant_id') is distinct from 'string' or jsonb_typeof(e->'run_id') is distinct from 'string'
      or jsonb_typeof(e->'sealed_token') is distinct from 'string' or length(e->>'sealed_token') = 0
      or case when jsonb_typeof(e) = 'object' then (select count(*) from jsonb_object_keys(e)) end <> 3) then
    return 'invalid_request';
  end if;
  begin
    select jsonb_agg(jsonb_build_object('grant_id', (e->>'grant_id')::uuid, 'run_id', (e->>'run_id')::uuid,
      'sealed_token', e->>'sealed_token') order by o) into entries
    from jsonb_array_elements(p_runs) with ordinality as x(e, o);
  exception when invalid_text_representation then
    return 'invalid_request';
  end;
  if (entries->0->>'grant_id')::uuid <> p_grant_id
    or (select count(distinct e->>'grant_id') from jsonb_array_elements(entries) e) <> jsonb_array_length(entries)
    or (select count(distinct e->>'run_id') from jsonb_array_elements(entries) e) <> jsonb_array_length(entries) then
    return 'invalid_request';
  end if;
  if not exists (select 1 from edra_private.dev_developers d where d.user_id = p_developer_id)
    or exists (select 1 from edra_private.dev_accounts a where a.user_id = p_developer_id) then
    return 'not_allowed';
  end if;
  if exists (select 1 from jsonb_array_elements(entries) e where not exists (
      select 1 from edra_private.dev_runs r where r.id = (e->>'run_id')::uuid and r.state = 'ready'
        and r.developer_id = p_developer_id and r.project_ref = p_project_ref and r.academy_id is not null)) then
    return 'run_unavailable';
  end if;
  if p_expires_at is null or p_expires_at <= now() + interval '1 minute' or not exists (
      select 1 from auth.sessions s where s.id = p_session_id and s.user_id = p_developer_id
        and (s.not_after is null or s.not_after > now())) then
    return 'session_inactive';
  end if;
  for entry in select e from jsonb_array_elements(entries) e loop
    insert into edra_private.dev_cli_grants (id, parent_id, developer_id, run_id, project_ref, session_id, redirect_uri, code_challenge,
      code_hash, code_expires_at, sealed_token, expires_at)
    values ((entry->>'grant_id')::uuid, case when idx = 0 then null else p_grant_id end, p_developer_id,
      (entry->>'run_id')::uuid, p_project_ref, p_session_id, p_redirect_uri, p_code_challenge,
      p_code_hash, now() + interval '2 minutes', entry->>'sealed_token', least(p_expires_at, now() + interval '1 hour'));
    idx := idx + 1;
  end loop;
  return 'opened';
end;
$$;

-- Redeems the primary row's code once and gives the family the token hash. The code, verifier, callback and the
-- primary row's authority must match; rows whose run is no longer available stay unusable through dev_cli_grant_live.
-- Returns the primary run, the expiry and every currently live academy of the family, or null.
create or replace function public.dev_cli_grant_exchange(
  p_grant_id uuid, p_code_hash text, p_code_challenge text, p_redirect_uri text, p_token_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare primary_row edra_private.dev_cli_grants%rowtype;
begin
  update edra_private.dev_cli_grants g set token_hash = p_token_hash, code_hash = null, exchanged_at = now()
  where g.id = p_grant_id and g.parent_id is null and g.code_hash = p_code_hash and g.code_challenge = p_code_challenge
    and g.redirect_uri = p_redirect_uri and g.token_hash is null and g.code_expires_at > now()
    and edra_private.dev_cli_grant_live(g)
  returning * into primary_row;
  if not found then return null; end if;
  update edra_private.dev_cli_grants g set token_hash = p_token_hash, code_hash = null, exchanged_at = primary_row.exchanged_at
  where g.parent_id = p_grant_id and g.token_hash is null and g.code_hash = p_code_hash;
  return jsonb_build_object('run_id', primary_row.run_id, 'expires_at', primary_row.expires_at,
    'runs', coalesce((select jsonb_agg(jsonb_build_object('run_id', g.run_id, 'academy_slug', a.slug, 'academy_name', a.name)
        order by g.parent_id nulls first, g.created_at, g.id)
      from edra_private.dev_cli_grants g
      join edra_private.dev_runs r on r.id = g.run_id
      join public.academies a on a.id = r.academy_id
      where (g.id = p_grant_id or g.parent_id = p_grant_id) and edra_private.dev_cli_grant_live(g)), '[]'::jsonb));
end;
$$;

-- The live rows of the family a CLI credential presents, one per academy that is still available, primary first.
-- Empty for anything not currently authorized. The credential must name the primary row.
create function public.dev_cli_grant_members(p_grant_id uuid, p_token_hash text, p_project_ref text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'developer_id', g.developer_id, 'run_id', g.run_id,
      'session_id', g.session_id, 'academy_id', r.academy_id, 'academy_slug', a.slug, 'academy_name', a.name,
      'sealed_token', g.sealed_token, 'expires_at', g.expires_at) order by g.parent_id nulls first, g.created_at, g.id), '[]'::jsonb)
  from edra_private.dev_cli_grants g
  join edra_private.dev_runs r on r.id = g.run_id
  join public.academies a on a.id = r.academy_id
  where (g.id = p_grant_id or g.parent_id = p_grant_id)
    and exists (select 1 from edra_private.dev_cli_grants p where p.id = p_grant_id and p.parent_id is null
      and p.token_hash = p_token_hash and p.project_ref = p_project_ref)
    and g.token_hash = p_token_hash and g.project_ref = p_project_ref
    and edra_private.dev_cli_grant_live(g);
$$;

-- Ends the whole family of the presented credential.
create or replace function public.dev_cli_grant_revoke(p_grant_id uuid, p_token_hash text)
returns void language sql security definer set search_path = '' as $$
  update edra_private.dev_cli_grants set revoked_at = now()
  where (id = p_grant_id or parent_id = p_grant_id) and token_hash = p_token_hash and revoked_at is null;
$$;

-- The stored receipt of an identical retry, null for a new key; a reused key with other input, another operation or
-- another run (academy) is refused.
create or replace function edra_private.dev_cli_replay(p_scope jsonb, p_key uuid, p_operation text, p_fingerprint text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare w edra_private.dev_cli_writes%rowtype;
begin
  select * into w from edra_private.dev_cli_writes x
  where x.developer_id = (p_scope->>'developer_id')::uuid and x.request_key = p_key;
  if not found then return null; end if;
  if w.operation <> p_operation or w.fingerprint <> p_fingerprint or w.run_id <> (p_scope->>'run_id')::uuid then
    raise exception using errcode = 'P0001', message = 'idempotency_conflict';
  end if;
  return w.receipt || jsonb_build_object('replayed', true);
end $$;

revoke all on function public.dev_cli_grant_open_runs(uuid, uuid, text, uuid, text, text, text, jsonb, timestamptz),
  public.dev_cli_grant_members(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.dev_cli_grant_open_runs(uuid, uuid, text, uuid, text, text, text, jsonb, timestamptz),
  public.dev_cli_grant_members(uuid, text, text)
  to service_role;
revoke all on function edra_private.dev_cli_replay(jsonb, uuid, text, text) from public, anon, authenticated, service_role;

commit;
