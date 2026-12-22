-- Multi-academy synthetic student accounts (docs/product/domains/development-tools.md, docs/technical/dev-data-cli.md,
-- docs/technical/dev-agent-cli.md).
--
-- Permits one synthetic Auth user/account owned by a registered dev run (`source_run_id is null`) to also hold
-- student profiles and annual records in additional registered dev academies of the SAME developer and project
-- (`source_run_id = <owning run id>`), while preserving every single-academy invariant:
--
-- * Staff accounts remain strictly single-academy and globally unique by user_id.
-- * Each generated Auth user has at most one primary/owning row (`source_run_id is null`) and at most one row per run.
-- * Shared rows (`source_run_id is not null`) must be `kind = 'student'`, reference a primary student row in another
--   run of the same developer and project (no chaining), share the exact same login phone, and hold their own distinct
--   annual_student_record_id in their target academy.
-- * Credential sealing stays bound to the owning run (`coalesce(source_run_id, run_id)`), returned by `dev_account` as
--   `credential_run_id` so Developer mode and local agent sessions can sign in from either academy without duplicating
--   Auth users or contacts.
-- * Session/preview/CLI target checks (`dev_account`, `dev_run_targets`, `dev_run_student`, `dev_agent_session_live`,
--   `dev_agent_session_open`, `dev_session_authorized`, `dev_command_begin`, `dev_command_complete`) require both the
--   target run and (for shared rows) the owning source run to be ready and owned by the same developer and project.
-- * `dev_shared_student_link` links a registered primary synthetic student from one academy of a multi-academy CLI grant
--   into another academy of the same grant, atomically, idempotently, and with full external-delivery suppression.
begin;

-- 1. Schema: allow multi-run student rows in edra_private.dev_accounts with strict ownership/sharing invariants.

alter table edra_private.dev_accounts
  add column source_run_id uuid references edra_private.dev_runs (id);

alter table edra_private.dev_accounts
  drop constraint dev_accounts_user_id_key;

alter table edra_private.dev_accounts
  add constraint dev_accounts_run_user_unique unique (run_id, user_id),
  add constraint dev_accounts_shared_shape check (
    source_run_id is null or (kind = 'student' and source_run_id <> run_id and user_id is not null)
  ),
  add constraint dev_accounts_source_account_fk foreign key (source_run_id, user_id)
    references edra_private.dev_accounts (run_id, user_id);

-- Every generated Auth user has at most one primary/owning run; lookups by user_id stay indexed.
create unique index dev_accounts_primary_user_idx
  on edra_private.dev_accounts (user_id)
  where user_id is not null and source_run_id is null;

create index dev_accounts_user_idx
  on edra_private.dev_accounts (user_id)
  where user_id is not null;

create index dev_accounts_source_run_idx
  on edra_private.dev_accounts (source_run_id)
  where source_run_id is not null;

create function edra_private.guard_dev_accounts_sharing()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  src edra_private.dev_accounts%rowtype;
  src_run edra_private.dev_runs%rowtype;
  tgt_run edra_private.dev_runs%rowtype;
begin
  if new.source_run_id is not null then
    select * into src from edra_private.dev_accounts a
    where a.run_id = new.source_run_id and a.user_id = new.user_id;
    if not found or src.source_run_id is not null or src.kind <> 'student' or src.state not in ('created', 'loaded') then
      raise exception using errcode = 'P0001', message = 'dev_shared_account_invalid_source';
    end if;
    if src.phone is distinct from new.phone then
      raise exception using errcode = 'P0001', message = 'dev_shared_account_phone_mismatch';
    end if;
    select * into src_run from edra_private.dev_runs r where r.id = new.source_run_id;
    select * into tgt_run from edra_private.dev_runs r where r.id = new.run_id;
    if src_run.id is null or tgt_run.id is null
      or src_run.developer_id is distinct from tgt_run.developer_id
      or src_run.project_ref is distinct from tgt_run.project_ref then
      raise exception using errcode = 'P0001', message = 'dev_shared_account_scope_mismatch';
    end if;
  elsif new.user_id is not null then
    if new.kind <> 'student' and exists (
      select 1 from edra_private.dev_accounts o
      where o.user_id = new.user_id and (o.run_id <> new.run_id or o.logical_id <> new.logical_id)
    ) then
      raise exception using errcode = 'P0001', message = 'dev_staff_account_not_shareable';
    end if;
    if tg_op = 'UPDATE' and exists (
      select 1 from edra_private.dev_accounts s
      where s.source_run_id = old.run_id and s.user_id = old.user_id
    ) then
      if new.kind <> 'student' or new.phone is distinct from old.phone or new.user_id is distinct from old.user_id then
        raise exception using errcode = 'P0001', message = 'dev_shared_account_primary_locked';
      end if;
    end if;
  end if;
  return new;
end;
$$;

create trigger dev_accounts_multi_academy_guard
  before insert or update on edra_private.dev_accounts
  for each row execute function edra_private.guard_dev_accounts_sharing();

revoke all on function edra_private.guard_dev_accounts_sharing() from public, anon, authenticated, service_role;

-- 2. Private usability helper: a loaded account of a ready run whose owning source run (when shared) is also ready
--    and belongs to the same developer and project.
create function edra_private.dev_account_usable(a edra_private.dev_accounts, r edra_private.dev_runs)
returns boolean language sql stable security definer set search_path = '' as $$
  select a.run_id = r.id and a.state = 'loaded' and r.state = 'ready' and r.academy_id is not null
    and (a.source_run_id is null or exists (
      select 1 from edra_private.dev_runs sr
      join edra_private.dev_accounts sa on sa.run_id = sr.id and sa.user_id = a.user_id
      where sr.id = a.source_run_id and sr.state = 'ready' and sr.academy_id is not null
        and sr.developer_id = r.developer_id and sr.project_ref = r.project_ref
        and sa.source_run_id is null and sa.kind = 'student' and sa.state in ('created', 'loaded')
        and sa.phone = a.phone
    ));
$$;
revoke all on function edra_private.dev_account_usable(edra_private.dev_accounts, edra_private.dev_runs)
  from public, anon, authenticated, service_role;

-- 3. Update registry, preview, agent, and CLI target resolution functions.

create or replace function public.dev_account(p_run_id uuid, p_logical_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', a.user_id,
    'phone', a.phone,
    'kind', a.kind,
    'display_name', a.display_name,
    'credential', coalesce(src.credential_ciphertext, a.credential_ciphertext),
    'credential_run_id', coalesce(a.source_run_id, a.run_id),
    'shared', a.source_run_id is not null
  )
  from edra_private.dev_accounts a
  join edra_private.dev_runs r on r.id = a.run_id
  left join edra_private.dev_accounts src
    on a.source_run_id is not null and src.run_id = a.source_run_id and src.user_id = a.user_id
  where a.run_id = p_run_id and a.logical_id = p_logical_id
    and edra_private.dev_account_usable(a, r);
$$;

create or replace function public.dev_run_targets(p_run_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'staff', coalesce((
      select jsonb_agg(jsonb_build_object(
        'logical_id', a.logical_id,
        'role', m.role,
        'display_name', coalesce(nullif(btrim(p.display_name), ''), nullif(btrim(p.full_name), ''), a.display_name)
      ) order by array_position(array['owner', 'head_admin', 'admin', 'instructor'], m.role::text), a.logical_id)
      from edra_private.dev_accounts a
      join public.academy_memberships m on m.user_id = a.user_id and m.academy_id = r.academy_id
      left join public.profiles p on p.id = a.user_id
      where a.run_id = r.id and a.kind <> 'student' and edra_private.dev_account_usable(a, r)
    ), '[]'::jsonb),
    'students', coalesce((
      select jsonb_agg(jsonb_build_object(
        'logical_id', a.logical_id,
        'display_name', coalesce(nullif(btrim(p.display_name), ''), nullif(btrim(p.full_name), ''), a.display_name),
        'annual_student_record_id', a.annual_student_record_id,
        'participation_type', s.participation_type,
        'shared', coalesce(sh.academy_count, 0) > 1,
        'academies', coalesce(sh.academies, '[]'::jsonb)
      ) order by x.activity desc, a.logical_id)
      from edra_private.dev_accounts a
      left join public.profiles p on p.id = a.user_id
      left join public.annual_student_records s on s.id = a.annual_student_record_id
      cross join lateral (select
        (select count(distinct g.lesson_id) from public.content_access_grants g where g.annual_record_id = a.annual_student_record_id)
        + (select count(*) from public.exam_submissions e where e.annual_student_record_id = a.annual_student_record_id)
        + (select count(*) from public.assignment_online_submissions o where o.record_id = a.annual_student_record_id)
        + (select count(*) from public.attendance_records t where t.annual_student_record_id = a.annual_student_record_id and t.status in ('present', 'late'))
        as activity
      ) x
      left join lateral (
        select count(*)::integer as academy_count,
          coalesce(jsonb_agg(ac.slug order by orun.ready_at desc, orun.id), '[]'::jsonb) as academies
        from edra_private.dev_accounts oa
        join edra_private.dev_runs orun on orun.id = oa.run_id
        join public.academies ac on ac.id = orun.academy_id
        where oa.user_id = a.user_id and oa.kind = 'student'
          and orun.developer_id = r.developer_id and orun.project_ref = r.project_ref
          and edra_private.dev_account_usable(oa, orun)
      ) sh on true
      where a.run_id = r.id and a.kind = 'student' and edra_private.dev_account_usable(a, r)
    ), '[]'::jsonb)
  )
  from edra_private.dev_runs r where r.id = p_run_id and r.state = 'ready';
$$;

create or replace function public.dev_run_student(p_run_id uuid, p_record_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'logical_id', a.logical_id,
    'annual_student_record_id', a.annual_student_record_id,
    'shared', a.source_run_id is not null,
    'source_run_id', a.source_run_id
  )
  from edra_private.dev_accounts a
  join edra_private.dev_runs r on r.id = a.run_id
  where a.run_id = p_run_id and a.kind = 'student' and a.annual_student_record_id = p_record_id
    and edra_private.dev_account_usable(a, r);
$$;

create or replace function edra_private.dev_agent_session_live(s edra_private.dev_agent_sessions)
returns boolean language sql stable security definer set search_path = '' as $$
  select s.ended_at is null and s.expires_at > now()
    and exists (
      select 1 from edra_private.dev_agent_runners g
      join edra_private.dev_runs r on r.id = s.run_id
      join edra_private.dev_accounts a on a.run_id = r.id and a.logical_id = s.logical_id and a.user_id = s.user_id
      where g.id = s.runner_id and edra_private.dev_agent_runner_live(g)
        and r.developer_id = g.developer_id and r.project_ref = g.project_ref
        and edra_private.dev_account_usable(a, r)
    );
$$;

create or replace function edra_private.dev_session_authorized(p_session_id uuid, p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from edra_private.dev_controls c
    join edra_private.dev_commands m on m.control_id = c.id and m.session_id = c.current_session_id
    join edra_private.dev_runs r on r.id = c.run_id
    join edra_private.dev_accounts a on a.run_id = r.id and a.logical_id = c.current_logical_id and a.user_id = p_user_id
    where c.current_session_id = p_session_id and m.user_id = p_user_id and m.revoked_at is null
      and edra_private.dev_control_live(c) and edra_private.dev_account_usable(a, r)
  ) or exists (
    select 1 from edra_private.dev_agent_sessions s
    where s.session_id = p_session_id and s.user_id = p_user_id and edra_private.dev_agent_session_live(s)
  );
$$;

create or replace function public.dev_agent_runs(p_runner_id uuid, p_token_hash text, p_project_ref text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'academy_id', r.academy_id, 'academy_slug', a.slug, 'academy_name', a.name,
      'recipe_version', r.recipe_version, 'ready_at', r.ready_at, 'refreshed_at', r.refreshed_at,
      'staff', (select count(*) from edra_private.dev_accounts x where x.run_id = r.id and x.kind <> 'student' and edra_private.dev_account_usable(x, r)),
      'students', (select count(*) from edra_private.dev_accounts x where x.run_id = r.id and x.kind = 'student' and edra_private.dev_account_usable(x, r)))
    order by r.ready_at desc, r.id), '[]'::jsonb)
  from edra_private.dev_agent_runners g
  join edra_private.dev_runs r on r.developer_id = g.developer_id and r.project_ref = g.project_ref and r.state = 'ready'
  join public.academies a on a.id = r.academy_id
  where g.id = p_runner_id and g.token_hash = p_token_hash and g.project_ref = p_project_ref
    and edra_private.dev_agent_runner_live(g);
$$;

create or replace function public.dev_agent_session_open(
  p_id uuid, p_runner_id uuid, p_token_hash text, p_project_ref text, p_request_id uuid, p_run_id uuid, p_logical_id text,
  p_user_id uuid, p_session_id uuid, p_receipt text, p_handoff_hash text, p_destination text, p_minutes integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  g edra_private.dev_agent_runners%rowtype;
  r edra_private.dev_runs%rowtype;
  expires timestamptz;
begin
  select * into g from edra_private.dev_agent_runners x where x.id = p_runner_id and x.token_hash = p_token_hash and x.project_ref = p_project_ref
  for update;
  if not found or not edra_private.dev_agent_runner_live(g) then return jsonb_build_object('result', 'unauthorized'); end if;
  select * into r from edra_private.dev_runs x where x.id = p_run_id and x.state = 'ready' and x.developer_id = g.developer_id
    and x.project_ref = g.project_ref and x.academy_id is not null;
  if not found then return jsonb_build_object('result', 'run_unavailable'); end if;
  if not exists (
    select 1 from edra_private.dev_accounts a
    where a.run_id = p_run_id and a.logical_id = p_logical_id and a.user_id = p_user_id
      and edra_private.dev_account_usable(a, r)
  ) then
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

create or replace function public.dev_command_begin(
  p_control_id uuid, p_command_id uuid, p_expected_revision integer, p_kind text, p_target_logical_id text,
  p_previous_session_id uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c edra_private.dev_controls%rowtype;
  m edra_private.dev_commands%rowtype;
  r edra_private.dev_runs%rowtype;
begin
  select * into c from edra_private.dev_controls where id = p_control_id for update;
  if not found then return jsonb_build_object('result', 'inactive'); end if;
  select * into m from edra_private.dev_commands where control_id = p_control_id and command_id = p_command_id;
  if found then
    if m.state = 'complete' and m.revision = c.revision and edra_private.dev_control_live(c)
      and p_previous_session_id in (m.previous_session_id, m.session_id) then
      return jsonb_build_object('result', 'replay', 'revision', m.revision, 'target_logical_id', m.target_logical_id,
        'receipt', m.receipt, 'session_id', m.session_id);
    end if;
    return jsonb_build_object('result', case when m.state = 'pending' and c.lease_command_id = m.command_id
      and c.lease_expires_at > now() then 'busy' else 'stale' end);
  end if;
  if not edra_private.dev_control_live(c) then return jsonb_build_object('result', 'inactive'); end if;
  if c.revision <> p_expected_revision then return jsonb_build_object('result', 'conflict', 'revision', c.revision); end if;
  if c.lease_command_id is not null and c.lease_expires_at > now() then return jsonb_build_object('result', 'busy'); end if;
  if p_previous_session_id is distinct from coalesce(c.current_session_id, c.original_session_id) then
    return jsonb_build_object('result', 'session_mismatch');
  end if;
  select * into r from edra_private.dev_runs where id = c.run_id;
  if p_kind not in ('enter', 'switch', 'return')
    or (p_target_logical_id is null and p_kind <> 'return')
    or (p_target_logical_id is not null and not exists (
      select 1 from edra_private.dev_accounts a
      where a.run_id = c.run_id and a.logical_id = p_target_logical_id and edra_private.dev_account_usable(a, r))) then
    return jsonb_build_object('result', 'invalid_target');
  end if;
  update edra_private.dev_commands set state = 'abandoned' where control_id = c.id and state = 'pending';
  insert into edra_private.dev_commands (control_id, command_id, revision, kind, target_logical_id, previous_session_id)
  values (c.id, p_command_id, c.revision + 1, p_kind, p_target_logical_id, p_previous_session_id);
  update edra_private.dev_controls set lease_command_id = p_command_id, lease_expires_at = now() + interval '30 seconds',
    updated_at = now()
  where id = c.id;
  return jsonb_build_object('result', 'begun', 'revision', c.revision + 1);
end;
$$;

create or replace function public.dev_command_complete(
  p_control_id uuid, p_command_id uuid, p_session_id uuid, p_user_id uuid, p_receipt text,
  p_set_prior boolean, p_prior_logical_id text, p_prior_return_path text, p_original_tokens text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  c edra_private.dev_controls%rowtype;
  m edra_private.dev_commands%rowtype;
  r edra_private.dev_runs%rowtype;
begin
  select * into c from edra_private.dev_controls where id = p_control_id for update;
  select * into m from edra_private.dev_commands where control_id = p_control_id and command_id = p_command_id for update;
  if c.id is null or m.control_id is null or m.state <> 'pending' or c.lease_command_id is distinct from p_command_id
    or c.lease_expires_at <= now() or not edra_private.dev_control_live(c) or m.revision <> c.revision + 1
    or (p_session_id is null) <> (m.target_logical_id is null) then
    update edra_private.dev_commands set state = 'abandoned' where control_id = p_control_id and command_id = p_command_id and state = 'pending';
    return 'lost';
  end if;
  select * into r from edra_private.dev_runs where id = coalesce(m.target_run_id, c.run_id);
  if m.target_run_id is not null and (r.id is null or r.developer_id <> c.developer_id or r.state <> 'ready') then return 'lost'; end if;
  if p_session_id is not null and not exists (
    select 1 from edra_private.dev_accounts a
    where a.run_id = r.id and a.logical_id = m.target_logical_id and a.user_id = p_user_id
      and edra_private.dev_account_usable(a, r)) then
    raise exception using errcode = 'P0001', message = 'dev_target_mismatch';
  end if;
  update edra_private.dev_commands set target_run_id = r.id, session_id = p_session_id, user_id = p_user_id, receipt = p_receipt,
    state = 'complete', completed_at = now()
  where control_id = c.id and command_id = p_command_id;
  update edra_private.dev_controls set run_id = r.id, revision = m.revision, current_logical_id = m.target_logical_id,
    current_session_id = p_session_id,
    prior_logical_id = case when p_set_prior then p_prior_logical_id else prior_logical_id end,
    prior_return_path = case when p_set_prior then p_prior_return_path else prior_return_path end,
    original_tokens = coalesce(p_original_tokens, original_tokens),
    lease_command_id = null, lease_expires_at = null, updated_at = now()
  where id = c.id;
  return 'completed';
end;
$$;

-- 4. Developer data CLI audit check & scoped multi-academy student link operation.

alter table edra_private.dev_cli_writes drop constraint dev_cli_writes_operation_check;
alter table edra_private.dev_cli_writes add constraint dev_cli_writes_operation_check
  check (operation in (
    'paper-exam-unmarked', 'paper-exam-partial', 'lesson-create', 'lesson-progress',
    'progress-timeline', 'section-artwork', 'announcement-as', 'announcement-activity',
    'shared-student-link'
  ));

-- Links one registered primary synthetic student from p_source_run_id into the selected target run (p_grant_id),
-- creating an academy_student_profiles row, an open-year annual_student_records row, and a shared edra_private.dev_accounts
-- row in one atomic transaction. Both runs must be live members of the same multi-academy CLI grant family.
create function public.dev_shared_student_link(
  p_grant_id uuid, p_token_hash text, p_project_ref text, p_key uuid,
  p_source_run_id uuid, p_source_record_id uuid, p_logical_id text,
  p_level_id text, p_track_id uuid, p_participation_type text,
  p_primary_group_id uuid, p_enrolled_at timestamptz, p_apply boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope jsonb;
  target_grant edra_private.dev_cli_grants%rowtype;
  source_run edra_private.dev_runs%rowtype;
  target_run_id uuid;
  target_academy_id uuid;
  target_year public.academic_years%rowtype;
  target_owner_id uuid;
  src_acc edra_private.dev_accounts%rowtype;
  src_rec public.annual_student_records%rowtype;
  grp public.groups%rowtype;
  v_logical_id text;
  v_enrolled_at timestamptz;
  v_profile_id uuid;
  v_record_id uuid;
  fingerprint text;
  replay jsonb;
  receipt jsonb;
begin
  if p_source_run_id is null or p_source_record_id is null or p_level_id is null
    or p_participation_type is null or p_participation_type not in ('in_person', 'online_only')
    or p_apply is null or (p_apply and p_key is null)
    or (p_logical_id is not null and p_logical_id !~ '^account:student:[a-z0-9-]+$')
    or (p_enrolled_at is not null and not isfinite(p_enrolled_at)) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;

  scope := edra_private.dev_cli_scope(p_grant_id, p_token_hash, p_project_ref, p_apply);
  target_run_id := (scope->>'run_id')::uuid;
  target_academy_id := (scope->>'academy_id')::uuid;
  if p_source_run_id = target_run_id then
    raise exception using errcode = 'P0001', message = 'same_academy';
  end if;

  select * into target_grant from edra_private.dev_cli_grants where id = p_grant_id;
  if not exists (
    select 1 from edra_private.dev_cli_grants sg
    where coalesce(sg.parent_id, sg.id) = coalesce(target_grant.parent_id, target_grant.id)
      and sg.run_id = p_source_run_id
      and sg.token_hash = p_token_hash and sg.project_ref = p_project_ref
      and edra_private.dev_cli_grant_live(sg)
  ) then
    raise exception using errcode = 'P0001', message = 'academy_unavailable';
  end if;

  begin
    if p_apply then
      select * into source_run from edra_private.dev_runs x where x.id = p_source_run_id for share nowait;
    else
      select * into source_run from edra_private.dev_runs x where x.id = p_source_run_id;
    end if;
  exception when lock_not_available then
    raise exception using errcode = 'P0001', message = 'busy';
  end;
  if not found or source_run.state <> 'ready' or source_run.academy_id is null then
    raise exception using errcode = 'P0001', message = 'academy_unavailable';
  end if;
  if source_run.lock_token is not null and source_run.lock_expires_at > now() then
    raise exception using errcode = 'P0001', message = 'busy';
  end if;

  select a.* into src_acc from edra_private.dev_accounts a
  where a.run_id = p_source_run_id and a.annual_student_record_id = p_source_record_id
    and a.kind = 'student' and a.state = 'loaded' and a.source_run_id is null and a.user_id is not null;
  if not found then
    raise exception using errcode = 'P0001', message = 'unregistered_student';
  end if;

  select x.* into src_rec from public.annual_student_records x
  where x.id = p_source_record_id and x.academy_id = source_run.academy_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'unregistered_student';
  end if;

  v_logical_id := coalesce(p_logical_id, 'account:student:shared-' || substr(replace(src_acc.user_id::text, '-', ''), 1, 8));
  select y.* into target_year from public.academic_years y
  where y.id = (scope->>'year_id')::uuid and y.academy_id = target_academy_id and y.closed_at is null;
  if not found then
    raise exception using errcode = 'P0001', message = 'year_unavailable';
  end if;

  v_enrolled_at := coalesce(
    p_enrolled_at,
    greatest((target_year.starts_on::timestamp at time zone 'Africa/Cairo'), least(clock_timestamp(), src_rec.created_at))
  );
  if v_enrolled_at < (target_year.starts_on::timestamp at time zone 'Africa/Cairo')
    or v_enrolled_at >= ((target_year.ends_on + 1)::timestamp at time zone 'Africa/Cairo')
    or v_enrolled_at > clock_timestamp() then
    raise exception using errcode = 'P0001', message = 'invalid_enrolled_at';
  end if;

  fingerprint := md5(jsonb_build_object(
    'source_run', p_source_run_id, 'source_record', p_source_record_id, 'logical_id', v_logical_id,
    'level_id', p_level_id, 'track_id', p_track_id, 'participation_type', p_participation_type,
    'primary_group_id', p_primary_group_id, 'enrolled_at', p_enrolled_at
  )::text);

  if p_apply then
    perform pg_advisory_xact_lock(hashtextextended('dev_cli:' || (scope->>'developer_id') || ':' || p_key, 0));
    replay := edra_private.dev_cli_replay(scope, p_key, 'shared-student-link', fingerprint);
    if replay is not null then return replay; end if;
  end if;

  if not exists (
    select 1 from public.academy_levels l
    where l.academy_id = target_academy_id and l.level_id = p_level_id and l.stopped_at is null
  ) then
    raise exception using errcode = 'P0001', message = 'invalid_level';
  end if;

  if p_track_id is not null then
    if not exists (
      select 1 from public.academy_tracks t
      where t.id = p_track_id and t.academy_id = target_academy_id and t.level_id = p_level_id
    ) then
      raise exception using errcode = 'P0001', message = 'invalid_track';
    end if;
  elsif exists (
    select 1 from public.academy_tracks t
    where t.academy_id = target_academy_id and t.level_id = p_level_id
  ) then
    raise exception using errcode = 'P0001', message = 'invalid_track';
  end if;

  if p_participation_type = 'online_only' then
    if p_primary_group_id is not null then
      raise exception using errcode = 'P0001', message = 'invalid_group';
    end if;
  else
    if p_primary_group_id is null then
      raise exception using errcode = 'P0001', message = 'invalid_group';
    end if;
    select g.* into grp from public.groups g
    where g.id = p_primary_group_id and g.academy_id = target_academy_id
      and g.academic_year_id = target_year.id and g.archived_at is null
      and g.level_id = p_level_id and g.track_id is not distinct from p_track_id;
    if not found then
      raise exception using errcode = 'P0001', message = 'invalid_group';
    end if;
  end if;

  if exists (select 1 from edra_private.dev_accounts a where a.run_id = target_run_id and (a.user_id = src_acc.user_id or a.logical_id = v_logical_id))
    or exists (select 1 from public.academy_student_profiles p where p.academy_id = target_academy_id and p.user_id = src_acc.user_id)
    or exists (select 1 from public.annual_student_records r where r.academy_id = target_academy_id and r.academic_year_id = target_year.id and r.student_phone = src_rec.student_phone) then
    raise exception using errcode = 'P0001', message = 'existing_student';
  end if;

  select a.user_id into target_owner_id from edra_private.dev_accounts a
  where a.run_id = target_run_id and a.kind = 'owner' and a.state = 'loaded' limit 1;
  target_owner_id := coalesce(target_owner_id, (scope->>'developer_id')::uuid);

  v_profile_id := md5('dev-shared-student:' || target_run_id || ':' || p_source_run_id || ':' || src_acc.user_id || ':profile')::uuid;
  v_record_id := md5('dev-shared-student:' || target_run_id || ':' || p_source_run_id || ':' || src_acc.user_id || ':record:' || target_year.id)::uuid;

  receipt := jsonb_build_object(
    'operation', 'shared-student-link',
    'sourceRunId', p_source_run_id,
    'sourceAcademyId', source_run.academy_id,
    'sourceStudentRecordId', p_source_record_id,
    'targetRunId', target_run_id,
    'targetAcademyId', target_academy_id,
    'userId', src_acc.user_id,
    'logicalId', v_logical_id,
    'displayName', src_acc.display_name,
    'profileId', v_profile_id,
    'studentRecordId', v_record_id,
    'levelId', p_level_id,
    'trackId', p_track_id,
    'participationType', p_participation_type,
    'primaryGroupId', p_primary_group_id,
    'enrolledAt', v_enrolled_at
  );
  if not p_apply then return receipt || jsonb_build_object('outcome', 'preview'); end if;

  insert into public.student_profiles (user_id, level_id, parent_phone, parent_phone_verified_at, created_at, updated_at)
  values (src_acc.user_id, src_rec.level_id, src_rec.parent_phone, v_enrolled_at, v_enrolled_at, v_enrolled_at)
  on conflict (user_id) do nothing;

  insert into public.academy_student_profiles (id, academy_id, created_at, created_by, user_id, linked_at)
  values (v_profile_id, target_academy_id, v_enrolled_at, target_owner_id, src_acc.user_id, v_enrolled_at);

  insert into public.annual_student_records (
    id, academy_id, academic_year_id, academy_student_profile_id, full_name,
    student_phone, parent_phone, level_id, track_id, primary_group_id,
    participation_type, created_at, updated_at, created_by
  ) values (
    v_record_id, target_academy_id, target_year.id, v_profile_id, src_rec.full_name,
    src_rec.student_phone, src_rec.parent_phone, p_level_id, p_track_id, p_primary_group_id,
    p_participation_type::public.student_participation_type, v_enrolled_at, v_enrolled_at, target_owner_id
  );

  insert into edra_private.dev_accounts (
    run_id, logical_id, kind, display_name, phone, user_id, annual_student_record_id,
    credential_ciphertext, state, source_run_id
  ) values (
    target_run_id, v_logical_id, 'student', src_acc.display_name, src_acc.phone, src_acc.user_id, v_record_id,
    src_acc.credential_ciphertext, 'loaded', p_source_run_id
  );

  return edra_private.dev_cli_record(
    scope, p_key, 'shared-student-link',
    jsonb_build_object('source_run_id', p_source_run_id, 'source_record_id', p_source_record_id,
      'user_id', src_acc.user_id, 'student_record_id', v_record_id, 'logical_id', v_logical_id),
    fingerprint,
    receipt || jsonb_build_object('outcome', 'applied')
  );
end;
$$;

revoke all on function public.dev_account(uuid, text),
  public.dev_run_targets(uuid),
  public.dev_run_student(uuid, uuid),
  public.dev_agent_runs(uuid, text, text),
  public.dev_agent_session_open(uuid, uuid, text, text, uuid, uuid, text, uuid, uuid, text, text, text, integer),
  public.dev_command_begin(uuid, uuid, integer, text, text, uuid),
  public.dev_command_complete(uuid, uuid, uuid, uuid, text, boolean, text, text, text),
  public.dev_shared_student_link(uuid, text, text, uuid, uuid, uuid, text, text, uuid, text, uuid, timestamptz, boolean)
  from public, anon, authenticated;

grant execute on function public.dev_account(uuid, text),
  public.dev_run_targets(uuid),
  public.dev_run_student(uuid, uuid),
  public.dev_agent_runs(uuid, text, text),
  public.dev_agent_session_open(uuid, uuid, text, text, uuid, uuid, text, uuid, uuid, text, text, text, integer),
  public.dev_command_begin(uuid, uuid, integer, text, text, uuid),
  public.dev_command_complete(uuid, uuid, uuid, uuid, text, boolean, text, text, text),
  public.dev_shared_student_link(uuid, text, text, uuid, uuid, uuid, text, text, uuid, text, uuid, timestamptz, boolean)
  to service_role;

revoke all on function edra_private.dev_agent_session_live(edra_private.dev_agent_sessions),
  edra_private.dev_session_authorized(uuid, uuid)
  from public, anon, authenticated, service_role;

commit;
