-- Local agent verification (docs/technical/dev-agent-cli.md): runner consent (open, single-use PKCE exchange, live
-- state, revocation; ordinary owners, generated accounts, ended sessions and other projects refused), the developer's
-- ready runs only (older recipes included), generated-account sessions (other runs, unloaded accounts and other
-- developers refused; eight live per runner; retry keys), single-use handoffs, and application authority through
-- edra_auth.session_allowed(): admitted only while the session, runner, developer allowlist, ready run and loaded
-- account all hold. Ending a session, expiry, removed access, a non-ready run and runner revocation end it at once.
-- Developer mode controls and ordinary sessions are unaffected. Browser roles reach nothing.
-- Run with `npm run test:db -- dev_agent_sessions` against the disposable GitHub Actions database. Rolled back.

do $$
declare t text; f text;
begin
  foreach t in array array['edra_private.dev_agent_runners', 'edra_private.dev_agent_sessions'] loop
    if has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select')
      or has_table_privilege('authenticated', t, 'insert') or has_table_privilege('service_role', t, 'select') then
      raise exception 'Agent table % is reachable by an API role', t;
    end if;
  end loop;
  foreach f in array array['public.dev_agent_runner_open(uuid,uuid,text,text,uuid,text,text,text)',
    'public.dev_agent_runner_exchange(uuid,text,text,text,text)', 'public.dev_agent_runner_state(uuid,text,text)',
    'public.dev_agent_runner_revoke(uuid,text)', 'public.dev_agent_runs(uuid,text,text)',
    'public.dev_agent_session_reissue(uuid,text,text,uuid,text)',
    'public.dev_agent_session_open(uuid,uuid,text,text,uuid,uuid,text,uuid,uuid,text,text,text,integer)',
    'public.dev_agent_handoff_redeem(uuid,text)', 'public.dev_agent_cookie_session(uuid,uuid)',
    'public.dev_agent_session_end(uuid,text,uuid,text)', 'public.dev_agent_session_revoked(uuid)', 'public.dev_agent_sessions(uuid,text,text)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      raise exception 'Agent function % is executable by a browser role', f;
    end if;
    if not has_function_privilege('service_role', f, 'execute') then raise exception 'Agent function % is not executable by service_role', f; end if;
  end loop;
  foreach f in array array['edra_private.dev_agent_runner_live(edra_private.dev_agent_runners)',
    'edra_private.dev_agent_session_live(edra_private.dev_agent_sessions)', 'edra_private.dev_session_authorized(uuid,uuid)'] loop
    if has_function_privilege('service_role', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      raise exception 'Private agent helper % is executable by an API role', f;
    end if;
  end loop;
end $$;

begin;

create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Agent check failed: %', label; end if; end $$;

create temporary table agent_ids(name text primary key, id uuid not null default gen_random_uuid());
insert into agent_ids(name) values ('dev'), ('dev-b'), ('owner'), ('gen-owner'), ('gen-inst'), ('gen-student'), ('gen-b'), ('academy'), ('academy-old'),
  ('academy-b'), ('run'), ('run-old'), ('run-b'), ('run-failed'), ('dev-session'), ('owner-session'), ('gen-session'), ('s-inst'), ('s-student'), ('s-student-secondary'),
  ('s-extra'), ('s-other'), ('runner'), ('runner-b'), ('r-owner'), ('r-gen'), ('r-inactive'), ('r-code'), ('a1'), ('a2'), ('a3'), ('a4'), ('a5'),
  ('q1'), ('q2'), ('q3'), ('q4'), ('q5');
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.agent_ids where name = label $$;
create function pg_temp.h(label text) returns text language sql as $$ select encode(sha256(convert_to(label, 'utf8')), 'hex') $$;
create function pg_temp.challenge(label text) returns text language sql as $$ select rpad(regexp_replace(label, '[^a-z]', '', 'g'), 43, 'c') $$;
create function pg_temp.runner(label text, developer text, session text) returns text language plpgsql as $$
declare opened text;
begin
  opened := public.dev_agent_runner_open(pg_temp.id(label), pg_temp.id(developer), 'abcdefghijklmnopqrst', 'Agent ' || label, pg_temp.id(session),
    'http://127.0.0.1:51235/callback', pg_temp.challenge(label), pg_temp.h(label || ':code'));
  if opened <> 'opened' then return opened; end if;
  return case when public.dev_agent_runner_exchange(pg_temp.id(label), pg_temp.h(label || ':code'), pg_temp.challenge(label),
    'http://127.0.0.1:51235/callback', pg_temp.h(label || ':token')) is null then 'not_exchanged' else 'live' end;
end $$;
create function pg_temp.open(id text, runner text, request text, run text, logical text, account text, session text) returns text language sql as $$
  select public.dev_agent_session_open(pg_temp.id(id), pg_temp.id(runner), pg_temp.h(runner || ':token'), 'abcdefghijklmnopqrst', pg_temp.id(request),
    pg_temp.id(run), logical, pg_temp.id(account), pg_temp.id(session), 'v1.receipt', pg_temp.h(id || ':handoff'), 'http://app.edra.localhost:3000/x', 120)->>'result' $$;
create function pg_temp.allowed(session text, account text) returns boolean language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.id(account), 'role', 'authenticated', 'session_id', pg_temp.id(session),
    'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', 1)))::text, true);
  perform set_config('edra.verified_session', '', true);
  return edra_auth.session_allowed();
end $$;

-- People, academies, the developer's ready runs (one with an older recipe) and generated accounts.
insert into auth.users(id) select id from agent_ids where name in ('dev', 'dev-b', 'owner', 'gen-owner', 'gen-inst', 'gen-student', 'gen-b');
insert into auth.sessions(id, user_id, created_at, updated_at) values
  (pg_temp.id('dev-session'), pg_temp.id('dev'), now(), now()), (pg_temp.id('owner-session'), pg_temp.id('owner'), now(), now()),
  (pg_temp.id('gen-session'), pg_temp.id('gen-owner'), now(), now()), (pg_temp.id('s-inst'), pg_temp.id('gen-inst'), now(), now()),
  (pg_temp.id('s-student'), pg_temp.id('gen-student'), now(), now()),
  (pg_temp.id('s-student-secondary'), pg_temp.id('gen-student'), now(), now()), (pg_temp.id('s-extra'), pg_temp.id('gen-inst'), now(), now()),
  (pg_temp.id('s-other'), pg_temp.id('gen-b'), now(), now());
insert into public.academies(id, name, slug, icon, subject, created_by) values
  (pg_temp.id('academy'), 'Agent A', 'agent-a-' || pg_temp.id('academy'), 'school', 'Math', pg_temp.id('owner')),
  (pg_temp.id('academy-old'), 'Agent Old', 'agent-old-' || pg_temp.id('academy-old'), 'school', 'Math', pg_temp.id('owner')),
  (pg_temp.id('academy-b'), 'Agent B', 'agent-b-' || pg_temp.id('academy-b'), 'school', 'Math', pg_temp.id('owner'));
insert into edra_private.dev_developers(user_id) values (pg_temp.id('dev')), (pg_temp.id('dev-b')), (pg_temp.id('gen-owner'));
insert into edra_private.dev_runs(id, project_ref, recipe_version, seed, reference_date, student_count, scenario_hash, developer_id, academy_id, state, ready_at) values
  (pg_temp.id('run'), 'abcdefghijklmnopqrst', 'edra-dev-v8', 'a', current_date, 20, repeat('b', 64), pg_temp.id('dev'), pg_temp.id('academy'), 'ready', now()),
  (pg_temp.id('run-old'), 'abcdefghijklmnopqrst', 'edra-dev-v1', 'b', current_date, 20, repeat('c', 64), pg_temp.id('dev'), pg_temp.id('academy-old'), 'ready', now() - interval '30 days'),
  (pg_temp.id('run-b'), 'abcdefghijklmnopqrst', 'edra-dev-v8', 'c', current_date, 20, repeat('d', 64), pg_temp.id('dev-b'), pg_temp.id('academy-b'), 'ready', now()),
  (pg_temp.id('run-failed'), 'abcdefghijklmnopqrst', 'edra-dev-v8', 'd', current_date, 20, repeat('e', 64), pg_temp.id('dev'), null, 'failed', null);
insert into edra_private.dev_contacts(phone, run_id, logical_id, purpose) values
  ('+201073361001', pg_temp.id('run'), 'account:staff:owner', 'login'), ('+201073361002', pg_temp.id('run'), 'account:staff:instructor-1', 'login'),
  ('+201073361003', pg_temp.id('run'), 'account:student:s1', 'login'), ('+201073361004', pg_temp.id('run'), 'account:student:pending', 'login'),
  ('+201073361005', pg_temp.id('run-b'), 'account:staff:owner', 'login');
insert into edra_private.dev_accounts(run_id, logical_id, kind, display_name, phone, user_id, credential_ciphertext, state) values
  (pg_temp.id('run'), 'account:staff:owner', 'owner', 'Owner', '+201073361001', pg_temp.id('gen-owner'), 'v1.a.b.c', 'loaded'),
  (pg_temp.id('run'), 'account:staff:instructor-1', 'instructor', 'Instructor', '+201073361002', pg_temp.id('gen-inst'), 'v1.a.b.c', 'loaded'),
  (pg_temp.id('run'), 'account:student:s1', 'student', 'S1', '+201073361003', pg_temp.id('gen-student'), 'v1.a.b.c', 'loaded'),
  (pg_temp.id('run'), 'account:student:pending', 'student', 'Pending', '+201073361004', null, null, 'reserved'),
  (pg_temp.id('run-b'), 'account:staff:owner', 'owner', 'B owner', '+201073361005', pg_temp.id('gen-b'), 'v1.a.b.c', 'loaded');

-- Baseline: generated sessions have no authority without a control or agent session; ordinary sessions do.
select pg_temp.check(not pg_temp.allowed('s-inst', 'gen-inst'), 'a generated session starts without authority');
select pg_temp.check(pg_temp.allowed('owner-session', 'owner'), 'an ordinary session is unaffected');

-- ---------------------------------------------------------------------------------------------
-- Runner consent

select pg_temp.check(pg_temp.runner('runner', 'dev', 'dev-session') = 'live', 'the developer authorizes a runner');
select pg_temp.check(pg_temp.runner('r-owner', 'owner', 'owner-session') = 'not_allowed', 'an ordinary academy owner is refused');
select pg_temp.check(pg_temp.runner('r-gen', 'gen-owner', 'gen-session') = 'not_allowed', 'a generated identity is refused even if allowlisted');
select pg_temp.check(pg_temp.runner('r-inactive', 'dev', 'owner-session') = 'session_inactive', 'another user''s browser session is refused');
select pg_temp.check(public.dev_agent_runner_exchange(pg_temp.id('runner'), pg_temp.h('runner:code'), pg_temp.challenge('runner'),
  'http://127.0.0.1:51235/callback', pg_temp.h('again')) is null, 'a code is redeemed once');
select public.dev_agent_runner_open(pg_temp.id('r-code'), pg_temp.id('dev'), 'abcdefghijklmnopqrst', 'Agent', pg_temp.id('dev-session'),
  'http://127.0.0.1:51235/callback', pg_temp.challenge('rcode'), pg_temp.h('r-code:code'));
select pg_temp.check(public.dev_agent_runner_exchange(pg_temp.id('r-code'), pg_temp.h('r-code:code'), pg_temp.challenge('other'), 'http://127.0.0.1:51235/callback', pg_temp.h('x')) is null, 'wrong verifier');
select pg_temp.check(public.dev_agent_runner_exchange(pg_temp.id('r-code'), pg_temp.h('r-code:code'), pg_temp.challenge('rcode'), 'http://127.0.0.1:51236/callback', pg_temp.h('x')) is null, 'wrong callback');
update edra_private.dev_agent_runners set code_expires_at = now() - interval '1 second', created_at = now() - interval '1 minute', expires_at = now() + interval '29 days' where id = pg_temp.id('r-code');
select pg_temp.check(public.dev_agent_runner_exchange(pg_temp.id('r-code'), pg_temp.h('r-code:code'), pg_temp.challenge('rcode'), 'http://127.0.0.1:51235/callback', pg_temp.h('x')) is null, 'expired code');
select pg_temp.check(public.dev_agent_runner_state(pg_temp.id('runner'), pg_temp.h('runner:token'), 'abcdefghijklmnopqrst')->>'developer_id' = pg_temp.id('dev')::text, 'live runner state');
select pg_temp.check(public.dev_agent_runner_state(pg_temp.id('runner'), pg_temp.h('runner:token'), 'zyxwvutsrqponmlkjihg') is null, 'another project is refused');
select pg_temp.check(public.dev_agent_runner_state(pg_temp.id('runner'), pg_temp.h('wrong'), 'abcdefghijklmnopqrst') is null, 'another token is refused');
-- The runner outlives the consenting browser session; it holds no developer session.
delete from auth.sessions where id = pg_temp.id('dev-session');
select pg_temp.check(public.dev_agent_runner_state(pg_temp.id('runner'), pg_temp.h('runner:token'), 'abcdefghijklmnopqrst') is not null, 'the runner does not depend on the consent session');

-- The developer's ready runs only, newest first, older recipes included.
select pg_temp.check((select array_agg(x->>'recipe_version' order by ord) from jsonb_array_elements(
  public.dev_agent_runs(pg_temp.id('runner'), pg_temp.h('runner:token'), 'abcdefghijklmnopqrst')) with ordinality t(x, ord)) = array['edra-dev-v8', 'edra-dev-v1'],
  'ready runs of the developer only, including an older recipe');

-- ---------------------------------------------------------------------------------------------
-- Sessions and authority

select pg_temp.check(pg_temp.open('a1', 'runner', 'q1', 'run-b', 'account:staff:owner', 'gen-b', 's-other') = 'run_unavailable', 'another developer''s run is refused');
select pg_temp.check(pg_temp.open('a1', 'runner', 'q1', 'run-failed', 'account:staff:owner', 'gen-owner', 'gen-session') = 'run_unavailable', 'a non-ready run is refused');
select pg_temp.check(pg_temp.open('a1', 'runner', 'q1', 'run', 'account:staff:owner', 'gen-b', 's-other') = 'invalid_target', 'another run''s account is refused');
select pg_temp.check(pg_temp.open('a1', 'runner', 'q1', 'run', 'account:student:pending', 'gen-student', 's-student') = 'invalid_target', 'an unloaded account is refused');
select pg_temp.check(pg_temp.open('a1', 'runner', 'q1', 'run', 'account:staff:instructor-1', 'gen-inst', 's-inst') = 'opened', 'an instructor session opens');
select pg_temp.check(pg_temp.open('a2', 'runner', 'q2', 'run', 'account:student:s1', 'gen-student', 's-student') = 'opened', 'an independent student session opens');
select pg_temp.check(pg_temp.open('a3', 'runner', 'q1', 'run', 'account:staff:instructor-1', 'gen-inst', 's-extra') = 'duplicate', 'a reused request key does not mint again');
select pg_temp.check(pg_temp.allowed('s-inst', 'gen-inst') and pg_temp.allowed('s-student', 'gen-student'), 'both agent sessions have authority at once');
select pg_temp.check(not pg_temp.allowed('s-extra', 'gen-inst'), 'an unrecorded session of the same account has none');
select pg_temp.check(not pg_temp.allowed('s-inst', 'gen-student'), 'a session is bound to its account');

-- Single-use handoff, reissue for a lost response, and the cookie-session lookup.
select pg_temp.check((public.dev_agent_session_reissue(pg_temp.id('runner'), pg_temp.h('runner:token'), 'abcdefghijklmnopqrst', pg_temp.id('q2'), pg_temp.h('a2:handoff2'))->>'result') = 'reissued', 'an unredeemed session is reissued');
select pg_temp.check(public.dev_agent_handoff_redeem(pg_temp.id('a2'), pg_temp.h('a2:handoff')) is null, 'the superseded handoff no longer works');
select pg_temp.check(public.dev_agent_handoff_redeem(pg_temp.id('a2'), pg_temp.h('a2:handoff2'))->>'receipt' = 'v1.receipt', 'the reissued handoff redeems');
select pg_temp.check(public.dev_agent_handoff_redeem(pg_temp.id('a2'), pg_temp.h('a2:handoff2')) is null, 'a handoff redeems once');
select pg_temp.check((public.dev_agent_session_reissue(pg_temp.id('runner'), pg_temp.h('runner:token'), 'abcdefghijklmnopqrst', pg_temp.id('q2'), pg_temp.h('a2:handoff3'))->>'result') = 'redeemed', 'a redeemed session is not reissued');
select pg_temp.check((public.dev_agent_session_reissue(pg_temp.id('runner'), pg_temp.h('runner:token'), 'abcdefghijklmnopqrst', pg_temp.id('q5'), pg_temp.h('x'))->>'result') = 'none', 'a new key mints');
update edra_private.dev_agent_sessions set handoff_expires_at = now() - interval '1 second' where id = pg_temp.id('a1');
select pg_temp.check(public.dev_agent_handoff_redeem(pg_temp.id('a1'), pg_temp.h('a1:handoff')) is null, 'an expired handoff is refused');
select pg_temp.check((public.dev_agent_cookie_session(pg_temp.id('s-student'), pg_temp.id('gen-student'))->>'agent_session_id')::uuid = pg_temp.id('a2'), 'the cookie lookup names the agent session');
select pg_temp.check(public.dev_agent_cookie_session(pg_temp.id('owner-session'), pg_temp.id('owner')) = '{"generated": false, "agent_session_id": null}'::jsonb, 'an ordinary session is not an agent session');

-- Every authority condition is evaluated now.
delete from edra_private.dev_developers where user_id = pg_temp.id('dev');
select pg_temp.check(not pg_temp.allowed('s-inst', 'gen-inst') and public.dev_agent_runner_state(pg_temp.id('runner'), pg_temp.h('runner:token'), 'abcdefghijklmnopqrst') is null, 'removing developer access ends authority');
insert into edra_private.dev_developers(user_id) values (pg_temp.id('dev'));
update edra_private.dev_runs set state = 'resetting' where id = pg_temp.id('run');
select pg_temp.check(not pg_temp.allowed('s-inst', 'gen-inst'), 'a run that is no longer ready ends authority');
update edra_private.dev_runs set state = 'ready' where id = pg_temp.id('run');
select pg_temp.check(pg_temp.allowed('s-inst', 'gen-inst'), 'authority returns while every condition holds');
update edra_private.dev_agent_sessions set created_at = now() - interval '3 hours', expires_at = now() - interval '1 hour' where id = pg_temp.id('a1');
select pg_temp.check(not pg_temp.allowed('s-inst', 'gen-inst'), 'an expired session has no authority');
select pg_temp.check(public.dev_agent_session_end(pg_temp.id('a2'), 'ended', pg_temp.id('runner-b'), pg_temp.h('runner-b:token')) is null, 'another runner cannot end a session');
select pg_temp.check(pg_temp.allowed('s-student', 'gen-student'), 'the student session is unaffected by the instructor''s expiry');
select pg_temp.check(public.dev_agent_session_end(pg_temp.id('a2'), 'ended', pg_temp.id('runner'), pg_temp.h('runner:token'))->>'receipt' = 'v1.receipt', 'the runner ends its session');
select pg_temp.check(not pg_temp.allowed('s-student', 'gen-student'), 'an ended session has no authority');

-- Eight live sessions per runner.
update edra_private.dev_agent_sessions set ended_at = null, end_reason = null where id = pg_temp.id('a2');
insert into edra_private.dev_agent_sessions (id, runner_id, request_id, run_id, logical_id, user_id, session_id, receipt, handoff_expires_at, destination, expires_at)
select gen_random_uuid(), pg_temp.id('runner'), gen_random_uuid(), pg_temp.id('run'), 'account:staff:owner', pg_temp.id('gen-owner'), gen_random_uuid(), 'v1.r',
  now(), 'http://app.edra.localhost:3000/', now() + interval '1 hour' from generate_series(1, 7);
select pg_temp.check(pg_temp.open('a4', 'runner', 'q4', 'run', 'account:staff:owner', 'gen-owner', 'gen-session') = 'limit', 'a ninth live session is refused');

-- Revocation ends every session of the runner at once and returns them for provider sign-out.
select pg_temp.check(jsonb_array_length(public.dev_agent_runner_revoke(pg_temp.id('runner'), pg_temp.h('wrong'))) = 0, 'a wrong token revokes nothing');
select pg_temp.check(jsonb_array_length(public.dev_agent_runner_revoke(pg_temp.id('runner'), pg_temp.h('runner:token'))) = 9, 'revocation returns the sessions to sign out');
select pg_temp.check(not pg_temp.allowed('s-student', 'gen-student'), 'revocation ends active sessions');
select pg_temp.check(not exists (select 1 from edra_private.dev_agent_sessions where runner_id = pg_temp.id('runner') and ended_at is null), 'every session is ended');
select pg_temp.check(public.dev_agent_runner_state(pg_temp.id('runner'), pg_temp.h('runner:token'), 'abcdefghijklmnopqrst') is null
  and public.dev_agent_runs(pg_temp.id('runner'), pg_temp.h('runner:token'), 'abcdefghijklmnopqrst') = '[]'::jsonb, 'a revoked runner reads nothing');
select pg_temp.check((public.dev_agent_session_reissue(pg_temp.id('runner'), pg_temp.h('runner:token'), 'abcdefghijklmnopqrst', pg_temp.id('q3'), pg_temp.h('y'))->>'result') = 'unauthorized', 'a revoked runner opens nothing');
select pg_temp.check(pg_temp.allowed('owner-session', 'owner'), 'ordinary sessions remain unaffected');

-- Shared multi-academy synthetic student: opens in the secondary run and loses authority if its source run stops being ready.
savepoint shared_agent_student;
insert into edra_private.dev_accounts(run_id, logical_id, kind, display_name, phone, user_id, annual_student_record_id, credential_ciphertext, state, source_run_id)
values (pg_temp.id('run-old'), 'account:student:shared-01', 'student', 'S1', '+201073361003', pg_temp.id('gen-student'), gen_random_uuid(), 'v1.a.b.c', 'loaded', pg_temp.id('run'));
update edra_private.dev_agent_runners set revoked_at = null where id = pg_temp.id('runner');
select pg_temp.check(pg_temp.open('a5', 'runner', 'q5', 'run-old', 'account:student:shared-01', 'gen-student', 's-student-secondary') = 'opened', 'shared student session opens in secondary run');
select pg_temp.check(pg_temp.allowed('s-student-secondary', 'gen-student'), 'shared student session has authority while both runs are ready');
update edra_private.dev_runs set state = 'failed' where id = pg_temp.id('run');
select pg_temp.check(not pg_temp.allowed('s-student-secondary', 'gen-student'), 'shared student loses authority when owning source run stops being ready');
rollback to savepoint shared_agent_student;

rollback;
