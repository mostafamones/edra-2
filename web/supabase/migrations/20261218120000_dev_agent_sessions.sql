-- Local agent verification (docs/product/domains/development-tools.md "Local agent verification",
-- docs/technical/dev-agent-cli.md).
--
-- * dev_agent_runners: a revocable credential for one trusted local agent runner. The local web server creates it
--   after the allowlisted developer consents in their own browser (authorization code + S256 PKCE, loopback
--   redirect). Only hashes of the code and the opaque runner token are stored. A runner is bound to the developer
--   and the configured development project, lasts at most 30 days and is usable only while it is unrevoked,
--   unexpired and the developer is still allowlisted and not a generated account. It holds no developer session.
-- * dev_agent_sessions: one ordinary password session of a generated account, minted by the server for a runner and
--   handed to a dedicated agent browser through a single-use, two-minute handoff code. The session has application
--   authority only while it is unended and unexpired (at most two hours), its runner is live, the run is ready and
--   belongs to the runner's developer and project, and the account is still a loaded account of that run.
--   Revoking the runner ends every one of its sessions in the same statement.
-- * edra_private.dev_session_authorized additionally admits such a session. Developer mode controls are unchanged.
--
-- Every table is closed to API roles; every adapter is service-role only.
begin;

create table edra_private.dev_agent_runners (
  id uuid primary key,
  developer_id uuid not null,
  project_ref text not null check (project_ref ~ '^[a-z]{20}$'),
  label text not null check (char_length(label) between 1 and 80),
  redirect_uri text not null check (redirect_uri ~ '^http://127\.0\.0\.1:[0-9]{4,5}/callback$'),
  code_challenge text not null check (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  code_hash text check (code_hash ~ '^[0-9a-f]{64}$'),
  code_expires_at timestamptz not null,
  token_hash text unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  exchanged_at timestamptz,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint dev_agent_runners_lifetime check (
    expires_at <= created_at + interval '30 days' and code_expires_at <= created_at + interval '2 minutes'),
  constraint dev_agent_runners_exchange_shape check (
    (token_hash is null) = (exchanged_at is null) and (token_hash is null) = (code_hash is not null))
);
create index dev_agent_runners_developer_idx on edra_private.dev_agent_runners (developer_id, created_at);

create table edra_private.dev_agent_sessions (
  id uuid primary key,
  runner_id uuid not null references edra_private.dev_agent_runners (id),
  -- The runner's retry key: a lost response is reissued for the same session instead of minting another.
  request_id uuid not null,
  run_id uuid not null references edra_private.dev_runs (id),
  logical_id text not null check (logical_id ~ '^account:(staff|student):[a-z0-9-]+$'),
  user_id uuid not null,
  session_id uuid not null unique,
  -- AES-256-GCM ciphertext of the issued access/refresh pair, bound to this session; used for the handoff and revocation.
  receipt text not null,
  handoff_hash text unique check (handoff_hash ~ '^[0-9a-f]{64}$'),
  handoff_expires_at timestamptz not null,
  redeemed_at timestamptz,
  destination text not null check (destination ~ '^https?://' and char_length(destination) <= 1400),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  end_reason text check (end_reason in ('ended', 'replaced', 'revoked')),
  -- Set once the provider session was also signed out.
  provider_revoked_at timestamptz,
  unique (runner_id, request_id),
  constraint dev_agent_sessions_lifetime check (expires_at <= created_at + interval '2 hours'),
  constraint dev_agent_sessions_end_shape check ((ended_at is null) = (end_reason is null)),
  constraint dev_agent_sessions_handoff_shape check ((redeemed_at is null) or (handoff_hash is null))
);
create index dev_agent_sessions_runner_idx on edra_private.dev_agent_sessions (runner_id, created_at);

alter table edra_private.dev_agent_runners enable row level security;
alter table edra_private.dev_agent_sessions enable row level security;
revoke all on edra_private.dev_agent_runners, edra_private.dev_agent_sessions from public, anon, authenticated, service_role;

-- Every authority condition of a runner, evaluated now.
create function edra_private.dev_agent_runner_live(g edra_private.dev_agent_runners)
returns boolean language sql stable security definer set search_path = '' as $$
  select g.revoked_at is null and g.token_hash is not null and g.expires_at > now()
    and exists (select 1 from edra_private.dev_developers d where d.user_id = g.developer_id)
    and not exists (select 1 from edra_private.dev_accounts a where a.user_id = g.developer_id);
$$;

-- Every authority condition of an issued agent session, evaluated now.
create function edra_private.dev_agent_session_live(s edra_private.dev_agent_sessions)
returns boolean language sql stable security definer set search_path = '' as $$
  select s.ended_at is null and s.expires_at > now()
    and exists (select 1 from edra_private.dev_agent_runners g join edra_private.dev_runs r on r.id = s.run_id
      where g.id = s.runner_id and edra_private.dev_agent_runner_live(g)
        and r.state = 'ready' and r.developer_id = g.developer_id and r.project_ref = g.project_ref and r.academy_id is not null)
    and exists (select 1 from edra_private.dev_accounts a
      where a.run_id = s.run_id and a.logical_id = s.logical_id and a.user_id = s.user_id and a.state = 'loaded');
$$;

-- Supersedes 20261021054218: a generated account's session is authorized as the current session of a live Developer
-- mode control (unchanged) or as a live local agent session.
create or replace function edra_private.dev_session_authorized(p_session_id uuid, p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from edra_private.dev_controls c
    join edra_private.dev_commands m on m.control_id = c.id and m.session_id = c.current_session_id
    where c.current_session_id = p_session_id and m.user_id = p_user_id and m.revoked_at is null
      and edra_private.dev_control_live(c)
  ) or exists (
    select 1 from edra_private.dev_agent_sessions s
    where s.session_id = p_session_id and s.user_id = p_user_id and edra_private.dev_agent_session_live(s)
  );
$$;

revoke all on function edra_private.dev_agent_runner_live(edra_private.dev_agent_runners),
  edra_private.dev_agent_session_live(edra_private.dev_agent_sessions), edra_private.dev_session_authorized(uuid, uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Runner adapters

-- Records browser consent: an unexchanged code valid for two minutes. The consenting developer's browser session must
-- be live. Returns opened, not_allowed or session_inactive.
create function public.dev_agent_runner_open(
  p_runner_id uuid, p_developer_id uuid, p_project_ref text, p_label text, p_session_id uuid, p_redirect_uri text,
  p_code_challenge text, p_code_hash text
) returns text language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from edra_private.dev_developers d where d.user_id = p_developer_id)
    or exists (select 1 from edra_private.dev_accounts a where a.user_id = p_developer_id) then
    return 'not_allowed';
  end if;
  if not exists (select 1 from auth.sessions s where s.id = p_session_id and s.user_id = p_developer_id
      and (s.not_after is null or s.not_after > now())) then
    return 'session_inactive';
  end if;
  insert into edra_private.dev_agent_runners (id, developer_id, project_ref, label, redirect_uri, code_challenge, code_hash,
    code_expires_at, expires_at)
  values (p_runner_id, p_developer_id, p_project_ref, p_label, p_redirect_uri, p_code_challenge, p_code_hash,
    now() + interval '2 minutes', now() + interval '30 days');
  return 'opened';
end;
$$;

-- Redeems a code once for the runner token hash. Null when the code, verifier, callback or authority does not match.
create function public.dev_agent_runner_exchange(
  p_runner_id uuid, p_code_hash text, p_code_challenge text, p_redirect_uri text, p_token_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  update edra_private.dev_agent_runners g set token_hash = p_token_hash, code_hash = null, exchanged_at = now()
  where g.id = p_runner_id and g.code_hash = p_code_hash and g.code_challenge = p_code_challenge
    and g.redirect_uri = p_redirect_uri and g.token_hash is null and g.code_expires_at > now() and g.revoked_at is null
    and g.expires_at > now()
    and exists (select 1 from edra_private.dev_developers d where d.user_id = g.developer_id)
    and not exists (select 1 from edra_private.dev_accounts a where a.user_id = g.developer_id)
  returning jsonb_build_object('expires_at', g.expires_at) into result;
  return result;
end;
$$;

-- The live runner a token presents. Null for anything not currently authorized.
create function public.dev_agent_runner_state(p_runner_id uuid, p_token_hash text, p_project_ref text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', g.id, 'developer_id', g.developer_id, 'label', g.label, 'created_at', g.created_at,
    'expires_at', g.expires_at)
  from edra_private.dev_agent_runners g
  where g.id = p_runner_id and g.token_hash = p_token_hash and g.project_ref = p_project_ref
    and edra_private.dev_agent_runner_live(g);
$$;

-- Revokes the presented runner and ends all its sessions at once. Returns the sessions whose provider sign-out the
-- server should still perform (idempotent; an unknown or mismatched token changes nothing).
create function public.dev_agent_runner_revoke(p_runner_id uuid, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  update edra_private.dev_agent_runners set revoked_at = coalesce(revoked_at, now())
  where id = p_runner_id and token_hash = p_token_hash;
  if not found then return '[]'::jsonb; end if;
  update edra_private.dev_agent_sessions set ended_at = now(), end_reason = 'revoked', handoff_hash = null
  where runner_id = p_runner_id and ended_at is null;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'run_id', s.run_id, 'receipt', s.receipt))
    from edra_private.dev_agent_sessions s where s.runner_id = p_runner_id and s.provider_revoked_at is null), '[]'::jsonb);
end;
$$;

-- Ready synthetic runs of the runner's developer in its project, newest first, including older recipes.
create function public.dev_agent_runs(p_runner_id uuid, p_token_hash text, p_project_ref text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'academy_id', r.academy_id, 'academy_slug', a.slug, 'academy_name', a.name,
      'recipe_version', r.recipe_version, 'ready_at', r.ready_at, 'refreshed_at', r.refreshed_at,
      'staff', (select count(*) from edra_private.dev_accounts x where x.run_id = r.id and x.kind <> 'student' and x.state = 'loaded'),
      'students', (select count(*) from edra_private.dev_accounts x where x.run_id = r.id and x.kind = 'student' and x.state = 'loaded'))
    order by r.ready_at desc, r.id), '[]'::jsonb)
  from edra_private.dev_agent_runners g
  join edra_private.dev_runs r on r.developer_id = g.developer_id and r.project_ref = g.project_ref and r.state = 'ready'
  join public.academies a on a.id = r.academy_id
  where g.id = p_runner_id and g.token_hash = p_token_hash and g.project_ref = p_project_ref
    and edra_private.dev_agent_runner_live(g);
$$;

-- ---------------------------------------------------------------------------------------------
-- Session adapters

-- Reissues the handoff of an unredeemed live session for a retried request. Results: none (mint a new session),
-- reissued (with the session), redeemed (already in a browser), unauthorized.
create function public.dev_agent_session_reissue(
  p_runner_id uuid, p_token_hash text, p_project_ref text, p_request_id uuid, p_handoff_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare g edra_private.dev_agent_runners%rowtype; s edra_private.dev_agent_sessions%rowtype;
begin
  select * into g from edra_private.dev_agent_runners x where x.id = p_runner_id and x.token_hash = p_token_hash and x.project_ref = p_project_ref;
  if not found or not edra_private.dev_agent_runner_live(g) then return jsonb_build_object('result', 'unauthorized'); end if;
  select * into s from edra_private.dev_agent_sessions x where x.runner_id = g.id and x.request_id = p_request_id for update;
  if not found then return jsonb_build_object('result', 'none'); end if;
  if s.redeemed_at is not null or not edra_private.dev_agent_session_live(s) then
    return jsonb_build_object('result', 'redeemed', 'id', s.id);
  end if;
  update edra_private.dev_agent_sessions set handoff_hash = p_handoff_hash, handoff_expires_at = now() + interval '2 minutes'
  where id = s.id;
  return jsonb_build_object('result', 'reissued', 'id', s.id, 'run_id', s.run_id, 'logical_id', s.logical_id,
    'destination', s.destination, 'expires_at', s.expires_at);
end;
$$;

-- Records a freshly minted generated-account session for the runner with its single-use handoff. Results: opened,
-- unauthorized, run_unavailable, invalid_target, limit (eight live sessions per runner) or duplicate (a concurrent
-- request with the same key won; the caller signs its own session out and reissues).
create function public.dev_agent_session_open(
  p_id uuid, p_runner_id uuid, p_token_hash text, p_project_ref text, p_request_id uuid, p_run_id uuid, p_logical_id text,
  p_user_id uuid, p_session_id uuid, p_receipt text, p_handoff_hash text, p_destination text, p_minutes integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare g edra_private.dev_agent_runners%rowtype; expires timestamptz;
begin
  select * into g from edra_private.dev_agent_runners x where x.id = p_runner_id and x.token_hash = p_token_hash and x.project_ref = p_project_ref
  for update;
  if not found or not edra_private.dev_agent_runner_live(g) then return jsonb_build_object('result', 'unauthorized'); end if;
  if not exists (select 1 from edra_private.dev_runs r where r.id = p_run_id and r.state = 'ready' and r.developer_id = g.developer_id
      and r.project_ref = g.project_ref and r.academy_id is not null) then
    return jsonb_build_object('result', 'run_unavailable');
  end if;
  if not exists (select 1 from edra_private.dev_accounts a where a.run_id = p_run_id and a.logical_id = p_logical_id
      and a.user_id = p_user_id and a.state = 'loaded') then
    return jsonb_build_object('result', 'invalid_target');
  end if;
  if exists (select 1 from edra_private.dev_agent_sessions s where s.runner_id = g.id and s.request_id = p_request_id) then
    return jsonb_build_object('result', 'duplicate');
  end if;
  if (select count(*) from edra_private.dev_agent_sessions s where s.runner_id = g.id and s.ended_at is null and s.expires_at > now()) >= 8 then
    return jsonb_build_object('result', 'limit');
  end if;
  expires := least(g.expires_at, now() + make_interval(mins => greatest(5, least(coalesce(p_minutes, 120), 120))));
  insert into edra_private.dev_agent_sessions (id, runner_id, request_id, run_id, logical_id, user_id, session_id, receipt, handoff_hash,
    handoff_expires_at, destination, expires_at)
  values (p_id, g.id, p_request_id, p_run_id, p_logical_id, p_user_id, p_session_id, p_receipt, p_handoff_hash,
    now() + interval '2 minutes', p_destination, expires);
  return jsonb_build_object('result', 'opened', 'id', p_id, 'expires_at', expires);
end;
$$;

-- Redeems a handoff code once. Null when it is unknown, used, expired or the session is no longer authorized.
create function public.dev_agent_handoff_redeem(p_session_id uuid, p_handoff_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  update edra_private.dev_agent_sessions s set redeemed_at = now(), handoff_hash = null
  where s.id = p_session_id and s.handoff_hash = p_handoff_hash and s.handoff_expires_at > now() and s.redeemed_at is null
    and edra_private.dev_agent_session_live(s)
  returning jsonb_build_object('id', s.id, 'run_id', s.run_id, 'receipt', s.receipt, 'destination', s.destination,
    'session_id', s.session_id, 'user_id', s.user_id) into result;
  return result;
end;
$$;

-- Whether an Auth session is an agent session, and whether it is a generated account at all. Used to keep the handoff
-- out of a browser that holds any other identity.
create function public.dev_agent_cookie_session(p_session_id uuid, p_user_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'agent_session_id', (select s.id from edra_private.dev_agent_sessions s where s.session_id = p_session_id and s.user_id = p_user_id),
    'generated', exists (select 1 from edra_private.dev_accounts a where a.user_id = p_user_id));
$$;

-- Ends one session (idempotent). With a runner token, only that runner's own sessions; without, the server ends a
-- session the browser presented as its own cookie session. Returns the receipt for provider sign-out, or null.
create function public.dev_agent_session_end(p_id uuid, p_reason text, p_runner_id uuid, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if p_reason not in ('ended', 'replaced') then raise exception using errcode = 'P0001', message = 'invalid_reason'; end if;
  update edra_private.dev_agent_sessions s
  set ended_at = coalesce(s.ended_at, now()), end_reason = coalesce(s.end_reason, p_reason), handoff_hash = null
  where s.id = p_id and (p_runner_id is null or exists (
    select 1 from edra_private.dev_agent_runners g where g.id = p_runner_id and g.id = s.runner_id and g.token_hash = p_token_hash))
  returning jsonb_build_object('id', s.id, 'run_id', s.run_id, 'receipt', s.receipt, 'provider_revoked', s.provider_revoked_at is not null)
  into result;
  return result;
end;
$$;

create function public.dev_agent_session_revoked(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  update edra_private.dev_agent_sessions set provider_revoked_at = coalesce(provider_revoked_at, now()) where id = p_id;
$$;

-- The runner's sessions of the last day, newest first, without ciphertext.
create function public.dev_agent_sessions(p_runner_id uuid, p_token_hash text, p_project_ref text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'run_id', s.run_id, 'academy_slug', a.slug, 'logical_id', s.logical_id,
      'destination', s.destination, 'created_at', s.created_at, 'expires_at', s.expires_at, 'redeemed', s.redeemed_at is not null,
      'live', edra_private.dev_agent_session_live(s), 'end_reason', s.end_reason)
    order by s.created_at desc), '[]'::jsonb)
  from edra_private.dev_agent_runners g
  join edra_private.dev_agent_sessions s on s.runner_id = g.id and s.created_at > now() - interval '1 day'
  join edra_private.dev_runs r on r.id = s.run_id
  left join public.academies a on a.id = r.academy_id
  where g.id = p_runner_id and g.token_hash = p_token_hash and g.project_ref = p_project_ref
    and edra_private.dev_agent_runner_live(g);
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.dev_agent_runner_open(uuid, uuid, text, text, uuid, text, text, text)',
    'public.dev_agent_runner_exchange(uuid, text, text, text, text)', 'public.dev_agent_runner_state(uuid, text, text)',
    'public.dev_agent_runner_revoke(uuid, text)', 'public.dev_agent_runs(uuid, text, text)',
    'public.dev_agent_session_reissue(uuid, text, text, uuid, text)',
    'public.dev_agent_session_open(uuid, uuid, text, text, uuid, uuid, text, uuid, uuid, text, text, text, integer)',
    'public.dev_agent_handoff_redeem(uuid, text)', 'public.dev_agent_cookie_session(uuid, uuid)',
    'public.dev_agent_session_end(uuid, text, uuid, text)', 'public.dev_agent_session_revoked(uuid)',
    'public.dev_agent_sessions(uuid, text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

commit;
