-- Developer data CLI (docs/product/domains/development-tools.md "Agent data editing", docs/technical/dev-data-cli.md).
--
-- * dev_cli_grants: a short-lived, revocable terminal grant. The local web server creates it after browser consent
--   (authorization code + S256 PKCE, loopback redirect) and stores only hashes of the code and the opaque CLI token,
--   plus the developer's access token sealed by the server (AES-256-GCM, bound to this grant). A grant is usable only
--   while it is unrevoked and unexpired (at most one hour, never past the sealed access token), the developer is
--   still allowlisted and not a generated account, the run is ready, belongs to the developer and the configured
--   project, and the bound Auth session still exists.
-- * dev_cli_writes: append-only receipts of every scoped privileged operation (developer, grant, run, operation,
--   target and outcome). No foreign keys to domain rows, so a later refresh keeps the audit trail.
-- * Scoped operations (service role only, called by the local web server for a verified grant): named paper-exam
--   fixtures, synthetic lesson creation with placeholder videos, and one student's lesson progress. Each one
--   revalidates the grant in its own transaction, refuses a run being refreshed, confines every target to the run's
--   academy and registered synthetic students, replays an identical retry and records its receipt. Preview writes
--   nothing. There is deliberately no operation that accepts SQL.
--
-- Every table is closed to API roles.
begin;

create table edra_private.dev_cli_grants (
  id uuid primary key,
  developer_id uuid not null,
  run_id uuid not null references edra_private.dev_runs (id),
  project_ref text not null check (project_ref ~ '^[a-z]{20}$'),
  session_id uuid not null,
  redirect_uri text not null check (redirect_uri ~ '^http://127\.0\.0\.1:[0-9]{4,5}/callback$'),
  code_challenge text not null check (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  code_hash text check (code_hash ~ '^[0-9a-f]{64}$'),
  code_expires_at timestamptz not null,
  token_hash text unique check (token_hash ~ '^[0-9a-f]{64}$'),
  sealed_token text not null,
  created_at timestamptz not null default now(),
  exchanged_at timestamptz,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint dev_cli_grants_lifetime check (
    expires_at <= created_at + interval '1 hour' and code_expires_at <= created_at + interval '2 minutes'),
  constraint dev_cli_grants_exchange_shape check (
    (token_hash is null) = (exchanged_at is null) and (token_hash is null) = (code_hash is not null))
);
create index dev_cli_grants_developer_idx on edra_private.dev_cli_grants (developer_id, created_at);

create table edra_private.dev_cli_writes (
  id uuid primary key default gen_random_uuid(),
  developer_id uuid not null,
  grant_id uuid not null references edra_private.dev_cli_grants (id),
  run_id uuid not null references edra_private.dev_runs (id),
  request_key uuid not null,
  operation text not null check (operation in ('paper-exam-unmarked', 'paper-exam-partial', 'lesson-create', 'lesson-progress')),
  target jsonb not null,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{32}$'),
  receipt jsonb not null,
  applied_at timestamptz not null default now(),
  unique (developer_id, request_key)
);
create index dev_cli_writes_run_idx on edra_private.dev_cli_writes (run_id, applied_at);

create function edra_private.dev_cli_writes_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'dev_cli_writes is append-only'; end $$;
create trigger dev_cli_writes_history before update or delete on edra_private.dev_cli_writes
for each row execute function edra_private.dev_cli_writes_append_only();

alter table edra_private.dev_cli_grants enable row level security;
alter table edra_private.dev_cli_writes enable row level security;
revoke all on edra_private.dev_cli_grants, edra_private.dev_cli_writes from public, anon, authenticated, service_role;
revoke all on function edra_private.dev_cli_writes_append_only() from public, anon, authenticated, service_role;

-- Every authority condition of a grant, evaluated now.
create function edra_private.dev_cli_grant_live(g edra_private.dev_cli_grants)
returns boolean language sql stable security definer set search_path = '' as $$
  select g.revoked_at is null and g.expires_at > now()
    and exists (select 1 from edra_private.dev_developers d where d.user_id = g.developer_id)
    and not exists (select 1 from edra_private.dev_accounts a where a.user_id = g.developer_id)
    and exists (select 1 from edra_private.dev_runs r where r.id = g.run_id and r.state = 'ready'
      and r.developer_id = g.developer_id and r.project_ref = g.project_ref and r.academy_id is not null)
    and exists (select 1 from auth.sessions s where s.id = g.session_id and s.user_id = g.developer_id
      and (s.not_after is null or s.not_after > now()));
$$;

-- The scope of one privileged operation: the live grant, its developer, ready run, academy and open year. Writes
-- share-lock the run row without waiting, so a refresh (which holds it, or its unexpired lock token) refuses them.
create function edra_private.dev_cli_scope(p_grant_id uuid, p_token_hash text, p_project_ref text, p_apply boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare g edra_private.dev_cli_grants%rowtype; r edra_private.dev_runs%rowtype; year_id uuid;
begin
  select * into g from edra_private.dev_cli_grants x
  where x.id = p_grant_id and x.token_hash = p_token_hash and x.project_ref = p_project_ref;
  if not found or not edra_private.dev_cli_grant_live(g) then
    raise exception using errcode = 'P0001', message = 'unauthorized';
  end if;
  begin
    if p_apply then select * into r from edra_private.dev_runs x where x.id = g.run_id for share nowait;
    else select * into r from edra_private.dev_runs x where x.id = g.run_id; end if;
  exception when lock_not_available then
    raise exception using errcode = 'P0001', message = 'busy';
  end;
  if r.lock_token is not null and r.lock_expires_at > now() then raise exception using errcode = 'P0001', message = 'busy'; end if;
  select y.id into year_id from public.academic_years y where y.academy_id = r.academy_id and y.closed_at is null;
  return jsonb_build_object('grant_id', g.id, 'developer_id', g.developer_id, 'run_id', r.id, 'academy_id', r.academy_id,
    'year_id', year_id);
end $$;

-- The stored receipt of an identical retry, null for a new key; a reused key with other input is refused.
create function edra_private.dev_cli_replay(p_scope jsonb, p_key uuid, p_operation text, p_fingerprint text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare w edra_private.dev_cli_writes%rowtype;
begin
  select * into w from edra_private.dev_cli_writes x
  where x.developer_id = (p_scope->>'developer_id')::uuid and x.request_key = p_key;
  if not found then return null; end if;
  if w.operation <> p_operation or w.fingerprint <> p_fingerprint then
    raise exception using errcode = 'P0001', message = 'idempotency_conflict';
  end if;
  return w.receipt || jsonb_build_object('replayed', true);
end $$;

create function edra_private.dev_cli_record(p_scope jsonb, p_key uuid, p_operation text, p_target jsonb, p_fingerprint text, p_receipt jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare id uuid := gen_random_uuid(); receipt jsonb := p_receipt || jsonb_build_object('write_id', id);
begin
  insert into edra_private.dev_cli_writes (id, developer_id, grant_id, run_id, request_key, operation, target, fingerprint, receipt)
  values (id, (p_scope->>'developer_id')::uuid, (p_scope->>'grant_id')::uuid, (p_scope->>'run_id')::uuid, p_key, p_operation,
    p_target, p_fingerprint, receipt);
  return receipt || jsonb_build_object('replayed', false);
end $$;

-- A loaded, registered synthetic student of a ready run, or null.
create function public.dev_run_student(p_run_id uuid, p_record_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('logical_id', a.logical_id, 'annual_student_record_id', a.annual_student_record_id)
  from edra_private.dev_accounts a join edra_private.dev_runs r on r.id = a.run_id
  where a.run_id = p_run_id and a.kind = 'student' and a.state = 'loaded' and r.state = 'ready'
    and a.annual_student_record_id = p_record_id;
$$;

revoke all on function edra_private.dev_cli_grant_live(edra_private.dev_cli_grants), edra_private.dev_cli_scope(uuid, text, text, boolean),
  edra_private.dev_cli_replay(jsonb, uuid, text, text), edra_private.dev_cli_record(jsonb, uuid, text, jsonb, text, jsonb)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Grant adapters

-- Records browser consent: an unexchanged code valid for two minutes. Returns opened or the refusal.
create function public.dev_cli_grant_open(
  p_grant_id uuid, p_developer_id uuid, p_run_id uuid, p_project_ref text, p_session_id uuid, p_redirect_uri text,
  p_code_challenge text, p_code_hash text, p_sealed_token text, p_expires_at timestamptz
) returns text language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from edra_private.dev_developers d where d.user_id = p_developer_id)
    or exists (select 1 from edra_private.dev_accounts a where a.user_id = p_developer_id) then
    return 'not_allowed';
  end if;
  if not exists (select 1 from edra_private.dev_runs r where r.id = p_run_id and r.state = 'ready'
      and r.developer_id = p_developer_id and r.project_ref = p_project_ref and r.academy_id is not null) then
    return 'run_unavailable';
  end if;
  if p_expires_at is null or p_expires_at <= now() + interval '1 minute' or not exists (
      select 1 from auth.sessions s where s.id = p_session_id and s.user_id = p_developer_id
        and (s.not_after is null or s.not_after > now())) then
    return 'session_inactive';
  end if;
  insert into edra_private.dev_cli_grants (id, developer_id, run_id, project_ref, session_id, redirect_uri, code_challenge,
    code_hash, code_expires_at, sealed_token, expires_at)
  values (p_grant_id, p_developer_id, p_run_id, p_project_ref, p_session_id, p_redirect_uri, p_code_challenge,
    p_code_hash, now() + interval '2 minutes', p_sealed_token, least(p_expires_at, now() + interval '1 hour'));
  return 'opened';
end;
$$;

-- Redeems a code once for the token hash. Null when the code, verifier, callback or authority does not match.
create function public.dev_cli_grant_exchange(
  p_grant_id uuid, p_code_hash text, p_code_challenge text, p_redirect_uri text, p_token_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  update edra_private.dev_cli_grants g set token_hash = p_token_hash, code_hash = null, exchanged_at = now()
  where g.id = p_grant_id and g.code_hash = p_code_hash and g.code_challenge = p_code_challenge
    and g.redirect_uri = p_redirect_uri and g.token_hash is null and g.code_expires_at > now()
    and edra_private.dev_cli_grant_live(g)
  returning jsonb_build_object('run_id', g.run_id, 'expires_at', g.expires_at) into result;
  return result;
end;
$$;

-- The live grant a CLI token presents, with the run's academy. Null for anything not currently authorized.
create function public.dev_cli_grant_state(p_grant_id uuid, p_token_hash text, p_project_ref text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', g.id, 'developer_id', g.developer_id, 'run_id', g.run_id, 'session_id', g.session_id,
    'academy_id', r.academy_id, 'academy_slug', a.slug, 'academy_name', a.name, 'sealed_token', g.sealed_token,
    'expires_at', g.expires_at)
  from edra_private.dev_cli_grants g
  join edra_private.dev_runs r on r.id = g.run_id
  join public.academies a on a.id = r.academy_id
  where g.id = p_grant_id and g.token_hash = p_token_hash and g.project_ref = p_project_ref
    and edra_private.dev_cli_grant_live(g);
$$;

create function public.dev_cli_grant_revoke(p_grant_id uuid, p_token_hash text)
returns void language sql security definer set search_path = '' as $$
  update edra_private.dev_cli_grants set revoked_at = now()
  where id = p_grant_id and token_hash = p_token_hash and revoked_at is null;
$$;

-- ---------------------------------------------------------------------------------------------
-- Scoped operations. Errors are P0001 with a stable code message.

-- Named historical paper-exam fixtures on a closed exam and an eligible registered synthetic student:
--   paper-exam-unmarked  accepted physical work, every mark unset
--   paper-exam-partial   accepted physical work with scores on a strict subset of Written Work questions
-- p_marks: [{question_id, score}] with decimal strings. Apply materializes the work the way
-- scripts/dev-academy/sql/load.sql accepts historical paper work and keeps marks private.
create function public.dev_paper_exam_fixture(
  p_grant_id uuid, p_token_hash text, p_project_ref text, p_key uuid, p_scenario text, p_exam_id uuid, p_record_id uuid,
  p_received_at timestamptz, p_marks jsonb, p_apply boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope jsonb;
  target public.exams%rowtype;
  rec public.annual_student_records%rowtype;
  marks jsonb;
  fingerprint text;
  replay jsonb;
  written integer;
  questions jsonb;
  submission uuid;
  receipt jsonb;
  developer uuid;
  claims text := current_setting('request.jwt.claims', true);
begin
  if p_scenario is null or p_scenario not in ('paper-exam-unmarked', 'paper-exam-partial') or p_exam_id is null or p_record_id is null
    or p_received_at is null or p_apply is null or (p_apply and p_key is null)
    or p_marks is null or jsonb_typeof(p_marks) <> 'array' or jsonb_array_length(p_marks) > 300
    or exists (select 1 from jsonb_array_elements(p_marks) e where jsonb_typeof(e) <> 'object'
      or jsonb_typeof(e->'question_id') is distinct from 'string' or jsonb_typeof(e->'score') is distinct from 'string'
      or case when jsonb_typeof(e) = 'object' then (select count(*) from jsonb_object_keys(e)) end <> 2) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('question_id', q, 'score', s) order by q), '[]'::jsonb) into marks
    from (select (e->>'question_id')::uuid as q, (e->>'score')::numeric as s from jsonb_array_elements(p_marks) e) x;
  exception when others then
    raise exception using errcode = 'P0001', message = 'invalid_marks';
  end;
  if (p_scenario = 'paper-exam-unmarked') <> (jsonb_array_length(marks) = 0)
    or (select count(distinct m->>'question_id') from jsonb_array_elements(marks) m) <> jsonb_array_length(marks) then
    raise exception using errcode = 'P0001', message = 'invalid_marks';
  end if;
  fingerprint := md5(jsonb_build_object('scenario', p_scenario, 'exam', p_exam_id, 'record', p_record_id,
    'received_at', p_received_at, 'marks', marks)::text);

  scope := edra_private.dev_cli_scope(p_grant_id, p_token_hash, p_project_ref, p_apply);
  developer := (scope->>'developer_id')::uuid;
  select z.* into target from public.exams z where z.id = p_exam_id and z.academy_id = (scope->>'academy_id')::uuid;
  if not found then raise exception using errcode = 'P0001', message = 'not_found'; end if;
  if p_apply then
    -- The exclusive exam lock serializes applications to one exam, so an identical retry finds the original receipt.
    target := edra_private.lock_exam(target.academy_id, p_exam_id, true);
    replay := edra_private.dev_cli_replay(scope, p_key, p_scenario, fingerprint);
    if replay is not null then return replay; end if;
  end if;

  if public.dev_run_student((scope->>'run_id')::uuid, p_record_id) is null then
    raise exception using errcode = 'P0001', message = 'unregistered_student';
  end if;
  if p_apply then perform edra_private.lock_exam_record(target, p_record_id); end if;
  select * into rec from public.annual_student_records x
  where x.id = p_record_id and x.academy_id = target.academy_id and x.academic_year_id = target.academic_year_id;
  if not found then raise exception using errcode = 'P0001', message = 'not_eligible'; end if;

  if target.archived_at is not null then raise exception using errcode = 'P0001', message = 'invalid_state'; end if;
  if not exists (select 1 from public.academic_years y where y.id = target.academic_year_id and y.closed_at is null) then
    raise exception using errcode = 'P0001', message = 'year_unavailable';
  end if;
  if target.opens_at is null or target.actual_closes_at is null or target.actual_closes_at > now()
    or not exists (select 1 from public.exam_closures c where c.exam_id = target.id) then
    raise exception using errcode = 'P0001', message = 'exam_not_closed';
  end if;
  select count(*) into written from public.exam_questions q join public.exam_parts p on p.id = q.part_id
  where q.exam_id = target.id and p.kind = 'written_work' and q.excluded_at is null;
  if written = 0 or exists (select 1 from public.exam_parts p where p.exam_id = target.id and p.kind <> 'written_work') then
    raise exception using errcode = 'P0001', message = 'not_paper_exam';
  end if;
  if rec.archived_at is not null or not edra_private.exam_is_eligible(target.id, p_record_id) then
    raise exception using errcode = 'P0001', message = 'not_eligible';
  end if;
  -- Received during the original window and after the student enrolled.
  if p_received_at < greatest(target.opens_at, rec.created_at)
    or p_received_at >= least(target.actual_closes_at, coalesce(target.offering_closed_at, 'infinity')) then
    raise exception using errcode = 'P0001', message = 'invalid_received_at';
  end if;
  if exists (select 1 from public.exam_work w where w.exam_id = target.id and w.annual_student_record_id = p_record_id)
    or exists (select 1 from public.exam_attempts a where a.exam_id = target.id and a.annual_student_record_id = p_record_id)
    or exists (select 1 from public.exam_result_publications x where x.exam_id = target.id and x.annual_student_record_id = p_record_id) then
    raise exception using errcode = 'P0001', message = 'existing_work';
  end if;
  if exists (
      select 1 from jsonb_to_recordset(marks) m(question_id uuid, score numeric)
      left join public.exam_questions q on q.id = m.question_id and q.exam_id = target.id and q.excluded_at is null
      left join public.exam_parts p on p.id = q.part_id
      where q.id is null or p.kind <> 'written_work' or m.score < 0 or m.score > q.max_score or m.score <> round(m.score, 2))
    or (p_scenario = 'paper-exam-partial' and jsonb_array_length(marks) >= written) then
    raise exception using errcode = 'P0001', message = 'invalid_marks';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('question_id', q.id, 'number', q.number, 'max_score', q.max_score::text,
      'excluded', q.excluded_at is not null, 'score', m->>'score') order by q.number), '[]'::jsonb) into questions
  from (select q.*, row_number() over (order by p.position, q.position) as number
    from public.exam_questions q join public.exam_parts p on p.id = q.part_id where q.exam_id = target.id) q
  left join jsonb_array_elements(marks) m on (m->>'question_id')::uuid = q.id;
  receipt := jsonb_build_object('operation', p_scenario, 'run_id', scope->>'run_id',
    'exam', jsonb_build_object('id', target.id, 'title', target.title, 'opens_at', target.opens_at,
      'closes_at', target.closes_at, 'actual_closes_at', target.actual_closes_at),
    'student', jsonb_build_object('annual_student_record_id', rec.id, 'full_name', rec.full_name, 'enrolled_at', rec.created_at),
    'received_at', p_received_at,
    'intended', jsonb_build_object('accepted_source', 'physical', 'marked_questions', jsonb_array_length(marks),
      'unmarked_questions', written - jsonb_array_length(marks), 'marks_private', true, 'announced', false),
    'questions', questions);
  if not p_apply then return receipt || jsonb_build_object('outcome', 'preview'); end if;

  -- Materialize as the developer (the recorded actor), at the historical times.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', developer)::text, true);
  perform set_config('request.jwt.claim.sub', '', true);
  -- Keep existing activity locks; set them at this receipt only when the exam had no work yet.
  update public.exams z set work_started_at = coalesce(z.work_started_at, p_received_at),
    structure_locked_at = coalesce(z.structure_locked_at, p_received_at)
  where z.id = target.id and (z.work_started_at is null or z.structure_locked_at is null);
  select z.* into target from public.exams z where z.id = target.id;
  insert into public.exam_work (exam_id, annual_student_record_id, academy_id, academic_year_id, created_at, updated_at)
  values (target.id, p_record_id, target.academy_id, target.academic_year_id, p_received_at, p_received_at);
  insert into public.exam_physical_drafts (exam_id, annual_student_record_id, academy_id, updated_by, updated_at)
  values (target.id, p_record_id, target.academy_id, developer, p_received_at);
  submission := edra_private.accept_exam_submission(target, p_record_id, 'physical', 'physical', p_received_at, target.actual_closes_at);
  insert into public.exam_marks (exam_id, annual_student_record_id, academy_id, question_id, score, updated_by, updated_at)
  select target.id, p_record_id, target.academy_id, m.question_id, m.score, developer, target.actual_closes_at
  from jsonb_to_recordset(marks) m(question_id uuid, score numeric);
  perform set_config('request.jwt.claims', coalesce(claims, ''), true);

  return edra_private.dev_cli_record(scope, p_key, p_scenario, jsonb_build_object('exam_id', target.id, 'annual_student_record_id', p_record_id),
    fingerprint, receipt || jsonb_build_object('outcome', 'applied', 'submission_id', submission,
      'student_state', edra_private.exam_student_row(target.id, p_record_id)));
end;
$$;

-- A published synthetic lesson with placeholder explanation videos and optional attached assignments, created the way
-- scripts/dev-academy/sql/curriculum.sql creates library lessons (revision 1 published by the recorded developer, placed
-- at the end of its program root by the existing trigger). p_videos: [{title, duration_seconds}]. Attached
-- assignments must belong to this academy and year, target the lesson's level and not belong to another lesson.
create function public.dev_lesson_create(
  p_grant_id uuid, p_token_hash text, p_project_ref text, p_key uuid, p_level_id text, p_title text, p_description text,
  p_access_days integer, p_videos jsonb, p_assignment_ids uuid[], p_apply boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope jsonb;
  academy uuid;
  year_id uuid;
  developer uuid;
  fingerprint text;
  replay jsonb;
  program uuid;
  lesson uuid;
  items jsonb;
  doc jsonb;
  receipt jsonb;
  t_now timestamptz := now();
begin
  if p_level_id is null or p_title is null or char_length(btrim(p_title)) not between 1 and 200 or p_description is null
    or char_length(p_description) > 10000 or p_access_days is null or p_access_days not between 1 and 3650 or p_apply is null
    or (p_apply and p_key is null) or p_assignment_ids is null or cardinality(p_assignment_ids) > 10
    or array_position(p_assignment_ids, null) is not null
    or p_videos is null or jsonb_typeof(p_videos) <> 'array' or jsonb_array_length(p_videos) not between 1 and 20
    or exists (select 1 from jsonb_array_elements(p_videos) v where jsonb_typeof(v) <> 'object'
      or jsonb_typeof(v->'title') is distinct from 'string' or jsonb_typeof(v->'duration_seconds') is distinct from 'number'
      or char_length(btrim(v->>'title')) not between 1 and 250
      or (v->>'duration_seconds')::numeric not between 1 and 43200
      or case when jsonb_typeof(v) = 'object' then (select count(*) from jsonb_object_keys(v)) end <> 2)
    or (select count(distinct x) from unnest(p_assignment_ids) x) <> cardinality(p_assignment_ids) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  fingerprint := md5(jsonb_build_object('level', p_level_id, 'title', p_title, 'description', p_description,
    'access_days', p_access_days, 'videos', p_videos, 'assignments', to_jsonb(p_assignment_ids))::text);
  scope := edra_private.dev_cli_scope(p_grant_id, p_token_hash, p_project_ref, p_apply);
  academy := (scope->>'academy_id')::uuid; year_id := (scope->>'year_id')::uuid; developer := (scope->>'developer_id')::uuid;
  if p_apply then
    -- Serialize this developer's retries of one key.
    perform pg_advisory_xact_lock(hashtextextended('dev_cli:' || developer || ':' || p_key, 0));
    replay := edra_private.dev_cli_replay(scope, p_key, 'lesson-create', fingerprint);
    if replay is not null then return replay; end if;
  end if;
  if year_id is null then raise exception using errcode = 'P0001', message = 'year_unavailable'; end if;
  if not exists (select 1 from public.academy_levels l where l.academy_id = academy and l.level_id = p_level_id) then
    raise exception using errcode = 'P0001', message = 'invalid_level';
  end if;
  if exists (select 1 from unnest(p_assignment_ids) x where not exists (
      select 1 from public.assignments a where a.id = x and a.academy_id = academy and a.academic_year_id = year_id
        and a.level_id = p_level_id and a.state <> 'archived'))
    or exists (select 1 from public.content_assessments c where c.kind = 'assignment' and c.assessment_id = any (p_assignment_ids)) then
    raise exception using errcode = 'P0001', message = 'invalid_assessment';
  end if;

  lesson := md5('dev-cli:' || developer || ':' || coalesce(p_key::text, 'preview') || ':lesson')::uuid;
  select jsonb_agg(item order by ord) into items from (
    select n as ord, jsonb_build_object('id', md5(lesson || ':video-item:' || n)::uuid, 'kind', 'explanation',
      'title', btrim(v->>'title'), 'assetId', md5(lesson || ':video:' || n)::uuid) as item
    from jsonb_array_elements(p_videos) with ordinality t(v, n)
    union all
    select 1000 + n, jsonb_build_object('id', md5(lesson || ':assessment-item:' || n)::uuid, 'kind', 'assessment',
      'title', a.title, 'assessmentKind', 'assignment', 'assessmentId', a.id)
    from unnest(p_assignment_ids) with ordinality t(x, n) join public.assignments a on a.id = x
  ) i;
  doc := jsonb_build_object('title', btrim(p_title), 'description', p_description, 'accessDays', p_access_days, 'items', items);
  receipt := jsonb_build_object('operation', 'lesson-create', 'run_id', scope->>'run_id', 'lesson_id', lesson,
    'level_id', p_level_id, 'document', doc, 'state', 'published', 'published_revision', 1);
  if not p_apply then return receipt || jsonb_build_object('outcome', 'preview'); end if;

  select p.id into program from public.content_programs p
  where p.academy_id = academy and p.academic_year_id = year_id and p.level_id = p_level_id and p.track_id is null
  order by p.id limit 1;
  if program is null then
    insert into public.content_programs (academy_id, academic_year_id, level_id, track_id)
    values (academy, year_id, p_level_id, null) returning id into program;
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', developer)::text, true);
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.content_lessons (id, academy_id, program_id, created_by, created_at, updated_at, version, state, draft,
    published_revision, published_version)
  values (lesson, academy, program, developer, t_now, t_now, 2, 'published', doc, 1, 2);
  insert into public.content_assets (id, academy_id, lesson_id, created_by, kind, name, mime_type, status, duration_seconds, placeholder, created_at)
  select (i->>'assetId')::uuid, academy, lesson, developer, 'video', i->>'title', 'video/placeholder', 'ready',
    (v->>'duration_seconds')::numeric, true, t_now
  from jsonb_array_elements(p_videos) with ordinality t(v, n)
  join lateral (select x from jsonb_array_elements(items) x where x->>'assetId' = md5(lesson || ':video:' || n)::uuid::text) j(i) on true;
  insert into public.content_assessments (academy_id, lesson_id, kind, assessment_id)
  select academy, lesson, 'assignment', x from unnest(p_assignment_ids) x;
  select draft into doc from public.content_lessons where id = lesson;
  insert into public.content_revisions (lesson_id, academy_id, revision, document, published_by, published_at)
  values (lesson, academy, 1, doc, developer, t_now);
  perform set_config('request.jwt.claims', '', true);

  return edra_private.dev_cli_record(scope, p_key, 'lesson-create', jsonb_build_object('lesson_id', lesson),
    fingerprint, receipt || jsonb_build_object('outcome', 'applied', 'document', doc));
end;
$$;

-- Sets one registered synthetic student's learning activity for one published lesson of their program, with the
-- records the playback RPCs write (scripts/dev-academy/sql/curriculum.sql "Learning activity"):
--   unopened   no saved coverage or playback sessions for this lesson
--   partial    the first explanation video opened and 40% watched; the rest unopened
--   completed  every explanation video opened and fully watched
-- Other students, other lessons and assessment work are untouched (assessment items complete through their own
-- domain commands). There is no stored lesson finish in this schema; completion is derived by the progress reads.
create function public.dev_lesson_progress(
  p_grant_id uuid, p_token_hash text, p_project_ref text, p_key uuid, p_record_id uuid, p_lesson_id uuid, p_state text,
  p_apply boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope jsonb;
  fingerprint text;
  replay jsonb;
  rec public.annual_student_records%rowtype;
  lesson public.content_lessons%rowtype;
  program public.content_programs%rowtype;
  doc jsonb;
  videos jsonb;
  receipt jsonb;
  t_now timestamptz := clock_timestamp();
begin
  if p_record_id is null or p_lesson_id is null or p_state is null or p_state not in ('unopened', 'partial', 'completed')
    or p_apply is null or (p_apply and p_key is null) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  fingerprint := md5(jsonb_build_object('record', p_record_id, 'lesson', p_lesson_id, 'state', p_state)::text);
  scope := edra_private.dev_cli_scope(p_grant_id, p_token_hash, p_project_ref, p_apply);
  if public.dev_run_student((scope->>'run_id')::uuid, p_record_id) is null then
    raise exception using errcode = 'P0001', message = 'unregistered_student';
  end if;
  if p_apply then
    select * into rec from public.annual_student_records x where x.id = p_record_id and x.academy_id = (scope->>'academy_id')::uuid for share;
  else
    select * into rec from public.annual_student_records x where x.id = p_record_id and x.academy_id = (scope->>'academy_id')::uuid;
  end if;
  if not found then raise exception using errcode = 'P0001', message = 'unregistered_student'; end if;
  if p_apply then
    select * into lesson from public.content_lessons l where l.id = p_lesson_id and l.academy_id = rec.academy_id for key share;
  else
    select * into lesson from public.content_lessons l where l.id = p_lesson_id and l.academy_id = rec.academy_id;
  end if;
  if not found then raise exception using errcode = 'P0001', message = 'not_found'; end if;
  if p_apply then
    replay := edra_private.dev_cli_replay(scope, p_key, 'lesson-progress', fingerprint);
    if replay is not null then return replay; end if;
  end if;
  if lesson.state <> 'published' or coalesce(lesson.published_revision, 0) < 1 then
    raise exception using errcode = 'P0001', message = 'not_published';
  end if;
  select * into program from public.content_programs p where p.id = lesson.program_id;
  if rec.archived_at is not null or program.academic_year_id <> rec.academic_year_id or program.level_id <> rec.level_id
    or (program.track_id is not null and program.track_id is distinct from rec.track_id) then
    raise exception using errcode = 'P0001', message = 'not_eligible';
  end if;
  select v.document into doc from public.content_revisions v where v.lesson_id = lesson.id and v.revision = lesson.published_revision;

  select coalesce(jsonb_agg(jsonb_build_object('item_id', i->>'id', 'asset_id', a.id, 'title', i->>'title',
      'duration_seconds', a.duration_seconds,
      'watched_seconds', case when p_state = 'completed' then a.duration_seconds
        when p_state = 'partial' and n = (select min(m) from jsonb_array_elements(doc->'items') with ordinality y(z, m) where z->>'kind' = 'explanation')
          then round(a.duration_seconds * 0.4, 2) else 0 end) order by n), '[]'::jsonb) into videos
  from jsonb_array_elements(doc->'items') with ordinality t(i, n)
  left join public.content_assets a on a.id = (i->>'assetId')::uuid and a.academy_id = lesson.academy_id
  where i->>'kind' = 'explanation';
  if jsonb_array_length(videos) = 0 then raise exception using errcode = 'P0001', message = 'no_videos'; end if;
  if exists (select 1 from jsonb_array_elements(videos) v where v->>'asset_id' is null or v->>'duration_seconds' is null) then
    raise exception using errcode = 'P0001', message = 'progress_unavailable';
  end if;
  receipt := jsonb_build_object('operation', 'lesson-progress', 'run_id', scope->>'run_id', 'lesson_id', lesson.id,
    'annual_student_record_id', rec.id, 'state', p_state, 'videos', videos,
    'assessments', (select coalesce(jsonb_agg(jsonb_build_object('item_id', i->>'id', 'kind', i->>'assessmentKind',
        'assessment_id', i->>'assessmentId') order by n), '[]'::jsonb)
      from jsonb_array_elements(doc->'items') with ordinality t(i, n) where i->>'kind' = 'assessment'),
    'before', edra_private.content_lesson_progress(lesson.id, rec.id, doc));
  if not p_apply then return receipt || jsonb_build_object('outcome', 'preview'); end if;

  delete from edra_private.content_progress_sessions s where s.annual_record_id = rec.id and s.lesson_id = lesson.id;
  delete from edra_private.content_video_progress w where w.annual_record_id = rec.id and w.lesson_id = lesson.id;
  insert into edra_private.content_video_progress (annual_record_id, lesson_id, asset_id, watched, position_seconds, resume_session, updated_at)
  select rec.id, lesson.id, (v->>'asset_id')::uuid, nummultirange(numrange(0, (v->>'watched_seconds')::numeric, '[)')),
    (v->>'watched_seconds')::numeric, md5(rec.id || ':' || lesson.id || ':' || (v->>'asset_id') || ':' || t_now)::uuid, t_now
  from jsonb_array_elements(videos) v where (v->>'watched_seconds')::numeric > 0;
  insert into edra_private.content_progress_sessions (id, annual_record_id, lesson_id, asset_id, item_id, sequence, created_at)
  select md5(rec.id || ':' || lesson.id || ':' || (v->>'asset_id') || ':' || t_now)::uuid, rec.id, lesson.id, (v->>'asset_id')::uuid,
    (v->>'item_id')::uuid, 1, t_now
  from jsonb_array_elements(videos) v where (v->>'watched_seconds')::numeric > 0;

  return edra_private.dev_cli_record(scope, p_key, 'lesson-progress',
    jsonb_build_object('lesson_id', lesson.id, 'annual_student_record_id', rec.id), fingerprint,
    receipt || jsonb_build_object('outcome', 'applied', 'after', edra_private.content_lesson_progress(lesson.id, rec.id, doc)));
end;
$$;

revoke all on function public.dev_cli_grant_open(uuid, uuid, uuid, text, uuid, text, text, text, text, timestamptz),
  public.dev_cli_grant_exchange(uuid, text, text, text, text), public.dev_cli_grant_state(uuid, text, text),
  public.dev_cli_grant_revoke(uuid, text), public.dev_run_student(uuid, uuid),
  public.dev_paper_exam_fixture(uuid, text, text, uuid, text, uuid, uuid, timestamptz, jsonb, boolean),
  public.dev_lesson_create(uuid, text, text, uuid, text, text, text, integer, jsonb, uuid[], boolean),
  public.dev_lesson_progress(uuid, text, text, uuid, uuid, uuid, text, boolean)
  from public, anon, authenticated;
grant execute on function public.dev_cli_grant_open(uuid, uuid, uuid, text, uuid, text, text, text, text, timestamptz),
  public.dev_cli_grant_exchange(uuid, text, text, text, text), public.dev_cli_grant_state(uuid, text, text),
  public.dev_cli_grant_revoke(uuid, text), public.dev_run_student(uuid, uuid),
  public.dev_paper_exam_fixture(uuid, text, text, uuid, text, uuid, uuid, timestamptz, jsonb, boolean),
  public.dev_lesson_create(uuid, text, text, uuid, text, text, text, integer, jsonb, uuid[], boolean),
  public.dev_lesson_progress(uuid, text, text, uuid, uuid, uuid, text, boolean)
  to service_role;

commit;
