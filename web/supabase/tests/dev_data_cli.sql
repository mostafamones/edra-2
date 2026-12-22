-- Developer data CLI (docs/technical/dev-data-cli.md): terminal grants (open, single-use PKCE exchange, live state,
-- revocation; ordinary owners, generated accounts, other projects, other developers' runs, ended sessions, removed
-- access, expiry and non-ready runs refused; multi-academy grants: all-or-nothing consent, family exchange, per-academy
-- liveness and revocation, per-run scoped checks and per-academy keys) and the scoped operations: named paper-exam fixtures (preview, apply,
-- identical replay, key conflict, existing work, eligibility, received-time window, strict subsets, rollback,
-- private marks, preserved official results, effect suppression, refresh refusal), synthetic lesson creation and one
-- student's lesson progress (unopened, partial, completed through the real progress reads; other students
-- unaffected). Cross-run, unregistered and cross-academy targets are refused. Browser roles reach nothing.
-- Run with `npm run test:db -- dev_data_cli` against the disposable GitHub Actions database. Rolled back.

do $$
declare t text; f text;
begin
  foreach t in array array['edra_private.dev_cli_grants', 'edra_private.dev_cli_writes'] loop
    if has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select')
      or has_table_privilege('authenticated', t, 'insert') or has_table_privilege('service_role', t, 'select') then
      raise exception 'Developer CLI table % is reachable by an API role', t;
    end if;
  end loop;
  foreach f in array array['public.dev_cli_grant_open(uuid,uuid,uuid,text,uuid,text,text,text,text,timestamptz)',
    'public.dev_cli_grant_exchange(uuid,text,text,text,text)', 'public.dev_cli_grant_state(uuid,text,text)',
    'public.dev_cli_grant_revoke(uuid,text)', 'public.dev_run_student(uuid,uuid)',
    'public.dev_cli_grant_open_runs(uuid,uuid,text,uuid,text,text,text,jsonb,timestamptz)', 'public.dev_cli_grant_members(uuid,text,text)',
    'public.dev_paper_exam_fixture(uuid,text,text,uuid,text,uuid,uuid,timestamptz,jsonb,boolean)',
    'public.dev_lesson_create(uuid,text,text,uuid,text,text,text,integer,jsonb,uuid[],boolean)',
    'public.dev_lesson_progress(uuid,text,text,uuid,uuid,uuid,text,boolean)',
    'public.dev_section_artwork(uuid,text,text,uuid,jsonb,boolean)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      raise exception 'Developer CLI function % is executable by a browser role', f;
    end if;
    if not has_function_privilege('service_role', f, 'execute') then raise exception 'Developer CLI function % is not executable by service_role', f; end if;
  end loop;
  foreach f in array array['edra_private.dev_cli_scope(uuid,text,text,boolean)', 'edra_private.dev_cli_replay(jsonb,uuid,text,text)',
    'edra_private.dev_cli_record(jsonb,uuid,text,jsonb,text,jsonb)'] loop
    if has_function_privilege('service_role', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      raise exception 'Private developer CLI helper % is executable by an API role', f;
    end if;
  end loop;
end $$;

begin;

create function public.edra_test_start_fixture_year() returns trigger language plpgsql as $fixture$
begin
  new.student_learning_started_at := coalesce(new.student_learning_started_at, now());
  new.student_learning_start_source := coalesce(new.student_learning_start_source, 'legacy');
  return new;
end $fixture$;
create trigger edra_test_fixture_year_started before insert on public.academic_years
for each row execute function public.edra_test_start_fixture_year();

create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Developer CLI check failed: %', label; end if; end $$;
create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected rejection: % (%)', expected, statement using errcode = 'XX001';
exception when sqlstate 'XX001' then raise;
  when others then if sqlerrm not like expected then raise exception 'Expected %, got %: %', expected, sqlerrm, statement; end if;
end $$;

create temporary table cli_ids(name text primary key, id uuid not null default gen_random_uuid());
insert into cli_ids(name) values ('dev'), ('dev-b'), ('owner'), ('owner-b'), ('gen-staff'), ('s1'), ('s2'), ('s3'), ('s4'), ('academy'), ('academy-b'),
  ('run'), ('run-b'), ('run-other-dev'), ('session'), ('session-b'), ('owner-session'), ('gen-session'), ('exam'), ('open-exam'), ('mixed-exam'), ('b-exam'),
  ('work'), ('other-work'), ('grant'), ('owner-grant'), ('gen-grant'), ('k1'), ('k2'), ('k3'), ('k4'), ('k5'), ('k6'), ('k7'), ('k8'), ('k9'),
  ('timeline'), ('retime'), ('l1'), ('l2'), ('l3'), ('l4'), ('art1'), ('art2'), ('sec-a'), ('sec-b'), ('sec-x'), ('program-b'),
  ('m1'), ('m1-run-b'), ('m2'), ('m2-run-other-dev'), ('m3'), ('m3-run'), ('m4'), ('m4-run-b'), ('mk');
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.cli_ids where name = label $$;
create function pg_temp.act(label text) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.id(label)::text, true) $$;
create function pg_temp.h(label text) returns text language sql as $$ select encode(sha256(convert_to(label, 'utf8')), 'hex') $$;
create function pg_temp.challenge(label text) returns text language sql as $$ select rpad(regexp_replace(label, '[^a-z]', '', 'g'), 43, 'c') $$;
-- A grant opened and exchanged for the developer and run; the token hash is h(label || ':token').
create function pg_temp.grant(label text, developer text, run text, session text) returns text language plpgsql as $$
declare opened text; exchanged jsonb;
begin
  opened := public.dev_cli_grant_open(pg_temp.id(label), pg_temp.id(developer), pg_temp.id(run), 'abcdefghijklmnopqrst', pg_temp.id(session),
    'http://127.0.0.1:51234/callback', pg_temp.challenge(label), pg_temp.h(label || ':code'), 'v1.sealed', now() + interval '50 minutes');
  if opened <> 'opened' then return opened; end if;
  exchanged := public.dev_cli_grant_exchange(pg_temp.id(label), pg_temp.h(label || ':code'), pg_temp.challenge(label),
    'http://127.0.0.1:51234/callback', pg_temp.h(label || ':token'));
  return case when exchanged is null then 'not_exchanged' else 'live' end;
end $$;
create function pg_temp.state(label text) returns jsonb language sql as $$
  select public.dev_cli_grant_state(pg_temp.id(label), pg_temp.h(label || ':token'), 'abcdefghijklmnopqrst') $$;
create function pg_temp.fixture(key text, scenario text, exam text, student text, received timestamptz, marks jsonb, apply boolean) returns jsonb language sql as $$
  select public.dev_paper_exam_fixture(pg_temp.id('grant'), pg_temp.h('grant:token'), 'abcdefghijklmnopqrst', pg_temp.id(key), scenario,
    pg_temp.id(exam), pg_temp.id('rec-' || student), received, marks, apply) $$;
create function pg_temp.progress(key text, student text, lesson uuid, state text, apply boolean) returns jsonb language sql as $$
  select public.dev_lesson_progress(pg_temp.id('grant'), pg_temp.h('grant:token'), 'abcdefghijklmnopqrst', pg_temp.id(key),
    pg_temp.id('rec-' || student), lesson, state, apply) $$;
create function pg_temp.learning(student text, lesson uuid) returns jsonb language plpgsql as $$
declare page jsonb;
begin
  perform pg_temp.act('owner');
  page := public.staff_student_learning(pg_temp.id('academy'), pg_temp.id('rec-' || student), 0);
  return (select x->'progress' from jsonb_array_elements(page->'lessons') x where (x->>'id')::uuid = lesson);
end $$;

-- People, academies, the developer's ready runs and registered synthetic students.
insert into auth.users(id) select id from cli_ids where name in ('dev', 'dev-b', 'owner', 'owner-b', 'gen-staff', 's1', 's2', 's3', 's4');
insert into auth.sessions(id, user_id, created_at, updated_at) values
  (pg_temp.id('session'), pg_temp.id('dev'), now(), now()), (pg_temp.id('session-b'), pg_temp.id('dev'), now(), now()),
  (pg_temp.id('owner-session'), pg_temp.id('owner'), now(), now()), (pg_temp.id('gen-session'), pg_temp.id('gen-staff'), now(), now());
insert into public.academies(id, name, slug, icon, subject, created_by) values
  (pg_temp.id('academy'), 'CLI A', 'cli-a-' || pg_temp.id('academy'), 'school', 'Math', pg_temp.id('owner')),
  (pg_temp.id('academy-b'), 'CLI B', 'cli-b-' || pg_temp.id('academy-b'), 'school', 'Math', pg_temp.id('owner-b'));
insert into public.academy_memberships(academy_id, user_id, role, created_by) values
  (pg_temp.id('academy'), pg_temp.id('owner'), 'owner', pg_temp.id('owner')),
  (pg_temp.id('academy'), pg_temp.id('dev'), 'instructor', pg_temp.id('owner')),
  (pg_temp.id('academy'), pg_temp.id('gen-staff'), 'admin', pg_temp.id('owner')),
  (pg_temp.id('academy-b'), pg_temp.id('owner-b'), 'owner', pg_temp.id('owner-b'));
insert into cli_ids(name, id) select 'year', id from public.academic_years where academy_id = pg_temp.id('academy');
insert into cli_ids(name, id) select 'year-b', id from public.academic_years where academy_id = pg_temp.id('academy-b');
insert into public.academy_levels(academy_id, level_id, sort_order) values
  (pg_temp.id('academy'), 'preparatory-3', 9), (pg_temp.id('academy'), 'secondary-1', 10), (pg_temp.id('academy-b'), 'preparatory-3', 9);
insert into edra_private.dev_developers(user_id) values (pg_temp.id('dev')), (pg_temp.id('dev-b')), (pg_temp.id('gen-staff'));
insert into edra_private.dev_runs(id, project_ref, recipe_version, seed, reference_date, student_count, scenario_hash, developer_id, academy_id, state, ready_at) values
  (pg_temp.id('run'), 'abcdefghijklmnopqrst', 'edra-dev-v8', 'cli', current_date, 20, repeat('b', 64), pg_temp.id('dev'), pg_temp.id('academy'), 'ready', now()),
  (pg_temp.id('run-b'), 'abcdefghijklmnopqrst', 'edra-dev-v8', 'cli-b', current_date, 20, repeat('c', 64), pg_temp.id('dev'), pg_temp.id('academy-b'), 'ready', now()),
  (pg_temp.id('run-other-dev'), 'abcdefghijklmnopqrst', 'edra-dev-v8', 'cli-c', current_date, 20, repeat('d', 64), pg_temp.id('dev-b'), null, 'failed', null);

select pg_temp.act('owner');
insert into cli_ids(name, id) select 'rec-' || s.name,
  (public.create_student_record(pg_temp.id('academy'), pg_temp.id('year'), 'CLI ' || s.name, '0107236000' || s.n, '01107236000',
    s.level, null, null, 'in_person')).id
from (values ('s1', 1, 'preparatory-3'), ('s2', 2, 'preparatory-3'), ('s3', 3, 'preparatory-3'), ('s4', 4, 'preparatory-3'), ('real', 5, 'preparatory-3'),
  ('other-level', 6, 'secondary-1')) s(name, n, level);
select pg_temp.act('owner-b');
insert into cli_ids(name, id) select 'rec-b', (public.create_student_record(pg_temp.id('academy-b'), pg_temp.id('year-b'), 'CLI B student',
  '01072360007', '01107236000', 'preparatory-3', null, null, 'in_person')).id;
-- Enrolled ten days ago, before the historical exam window.
-- Fixture backdating only: the record-identity guard (correctly) refuses created_at changes through normal writes.
set local session_replication_role = replica;
update public.annual_student_records set created_at = now() - interval '10 days'
where id in (select id from cli_ids where name like 'rec-%' and name <> 'rec-s4');
update public.annual_student_records set created_at = now() - interval '2 days' where id = pg_temp.id('rec-s4');
set local session_replication_role = origin;

insert into edra_private.dev_contacts(phone, run_id, logical_id, purpose) values
  ('+201072361001', pg_temp.id('run'), 'account:student:s1', 'login'), ('+201072361002', pg_temp.id('run'), 'account:student:s2', 'login'),
  ('+201072361003', pg_temp.id('run'), 'account:student:s3', 'login'), ('+201072361004', pg_temp.id('run'), 'account:student:s4', 'login'),
  ('+201072361005', pg_temp.id('run'), 'account:staff:admin', 'login'), ('+201072361006', pg_temp.id('run'), 'account:student:other', 'login'),
  ('+201072361007', pg_temp.id('run-b'), 'account:student:b', 'login');
insert into edra_private.dev_accounts(run_id, logical_id, kind, display_name, phone, user_id, annual_student_record_id, credential_ciphertext, state) values
  (pg_temp.id('run'), 'account:student:s1', 'student', 'S1', '+201072361001', pg_temp.id('s1'), pg_temp.id('rec-s1'), 'v1.a.b.c', 'loaded'),
  (pg_temp.id('run'), 'account:student:s2', 'student', 'S2', '+201072361002', pg_temp.id('s2'), pg_temp.id('rec-s2'), 'v1.a.b.c', 'loaded'),
  (pg_temp.id('run'), 'account:student:s3', 'student', 'S3', '+201072361003', pg_temp.id('s3'), pg_temp.id('rec-s3'), 'v1.a.b.c', 'loaded'),
  (pg_temp.id('run'), 'account:student:s4', 'student', 'S4', '+201072361004', pg_temp.id('s4'), pg_temp.id('rec-s4'), 'v1.a.b.c', 'loaded'),
  (pg_temp.id('run'), 'account:student:other', 'student', 'Other', '+201072361006', null, pg_temp.id('rec-other-level'), null, 'reserved'),
  (pg_temp.id('run'), 'account:staff:admin', 'admin', 'Admin', '+201072361005', pg_temp.id('gen-staff'), null, 'v1.a.b.c', 'loaded'),
  (pg_temp.id('run-b'), 'account:student:b', 'student', 'B', '+201072361007', null, pg_temp.id('rec-b'), null, 'reserved');

-- ---------------------------------------------------------------------------------------------
-- Grants

select pg_temp.check(pg_temp.grant('grant', 'dev', 'run', 'session') = 'live', 'developer grant opens and exchanges');
select pg_temp.check(pg_temp.state('grant')->>'academy_id' = pg_temp.id('academy')::text, 'live state names the run academy');
select pg_temp.check(pg_temp.state('grant') ? 'sealed_token' and not (pg_temp.state('grant') ? 'token_hash'), 'state returns the sealed token, not hashes');
select pg_temp.check(public.dev_cli_grant_exchange(pg_temp.id('grant'), pg_temp.h('grant:code'), pg_temp.challenge('grant'),
  'http://127.0.0.1:51234/callback', pg_temp.h('again')) is null, 'a code is redeemed once');
select pg_temp.check(public.dev_cli_grant_state(pg_temp.id('grant'), pg_temp.h('grant:token'), 'zyxwvutsrqponmlkjihg') is null, 'another project is refused');
select pg_temp.check(public.dev_cli_grant_state(pg_temp.id('grant'), pg_temp.h('wrong'), 'abcdefghijklmnopqrst') is null, 'another token is refused');
select pg_temp.check(pg_temp.grant('owner-grant', 'owner', 'run', 'owner-session') = 'not_allowed', 'an ordinary academy owner is refused');
select pg_temp.check(pg_temp.grant('gen-grant', 'gen-staff', 'run', 'gen-session') = 'not_allowed', 'a generated preview identity is refused even if allowlisted');
select pg_temp.check(pg_temp.grant('k1', 'dev', 'run-other-dev', 'session') = 'run_unavailable', 'another developer''s or non-ready run is refused');
select pg_temp.check(public.dev_cli_grant_open(pg_temp.id('k2'), pg_temp.id('dev'), pg_temp.id('run'), 'zyxwvutsrqponmlkjihg', pg_temp.id('session'),
  'http://127.0.0.1:51234/callback', pg_temp.challenge('k2'), pg_temp.h('k2:code'), 'v1.sealed', now() + interval '50 minutes') = 'run_unavailable',
  'a grant for another project is refused');
select pg_temp.check(public.dev_cli_grant_open(pg_temp.id('k3'), pg_temp.id('dev'), pg_temp.id('run'), 'abcdefghijklmnopqrst', pg_temp.id('owner-session'),
  'http://127.0.0.1:51234/callback', pg_temp.challenge('k3'), pg_temp.h('k3:code'), 'v1.sealed', now() + interval '50 minutes') = 'session_inactive',
  'another user''s session is refused');
-- Wrong verifier, wrong callback and an expired code never exchange.
select public.dev_cli_grant_open(pg_temp.id('k4'), pg_temp.id('dev'), pg_temp.id('run'), 'abcdefghijklmnopqrst', pg_temp.id('session-b'),
  'http://127.0.0.1:51234/callback', pg_temp.challenge('k4'), pg_temp.h('k4:code'), 'v1.sealed', now() + interval '50 minutes');
select pg_temp.check(public.dev_cli_grant_exchange(pg_temp.id('k4'), pg_temp.h('k4:code'), pg_temp.challenge('other'), 'http://127.0.0.1:51234/callback', pg_temp.h('k4:token')) is null, 'wrong verifier');
select pg_temp.check(public.dev_cli_grant_exchange(pg_temp.id('k4'), pg_temp.h('k4:code'), pg_temp.challenge('k4'), 'http://127.0.0.1:51235/callback', pg_temp.h('k4:token')) is null, 'wrong callback');
update edra_private.dev_cli_grants set code_expires_at = now() - interval '1 second', created_at = now() - interval '1 minute' where id = pg_temp.id('k4');
select pg_temp.check(public.dev_cli_grant_exchange(pg_temp.id('k4'), pg_temp.h('k4:code'), pg_temp.challenge('k4'), 'http://127.0.0.1:51234/callback', pg_temp.h('k4:token')) is null, 'expired code');
-- Expiry, ended session, removed access, non-ready run and revocation end authority.
select pg_temp.check(pg_temp.grant('k5', 'dev', 'run', 'session-b') = 'live', 'second grant');
update edra_private.dev_cli_grants set expires_at = now() - interval '1 second' where id = pg_temp.id('k5');
select pg_temp.check(pg_temp.state('k5') is null, 'an expired grant is refused');
select pg_temp.check(pg_temp.grant('k6', 'dev', 'run', 'session-b') = 'live', 'third grant');
delete from auth.sessions where id = pg_temp.id('session-b');
select pg_temp.check(pg_temp.state('k6') is null, 'ending the bound session ends the grant');
delete from edra_private.dev_developers where user_id = pg_temp.id('dev');
select pg_temp.check(pg_temp.state('grant') is null, 'removing developer access ends the grant');
insert into edra_private.dev_developers(user_id) values (pg_temp.id('dev'));
update edra_private.dev_runs set state = 'failed' where id = pg_temp.id('run');
select pg_temp.check(pg_temp.state('grant') is null, 'a run that is not ready ends the grant');
update edra_private.dev_runs set state = 'ready' where id = pg_temp.id('run');
select pg_temp.check(pg_temp.state('grant') is not null, 'the grant is live again');
select pg_temp.check(pg_temp.grant('k7', 'dev', 'run-b', 'session') = 'live', 'a grant for the second run');
select public.dev_cli_grant_revoke(pg_temp.id('k7'), pg_temp.h('wrong'));
select pg_temp.check(pg_temp.state('k7') is not null, 'revocation needs the token');
select public.dev_cli_grant_revoke(pg_temp.id('k7'), pg_temp.h('k7:token'));
select pg_temp.check(pg_temp.state('k7') is null, 'logout revokes the grant');
select pg_temp.check(public.dev_run_student(pg_temp.id('run'), pg_temp.id('rec-s1')) is not null
  and public.dev_run_student(pg_temp.id('run'), pg_temp.id('rec-real')) is null
  and public.dev_run_student(pg_temp.id('run'), pg_temp.id('rec-b')) is null, 'registered students only, per run');
select pg_temp.expect_error($$select pg_temp.progress('k8', 's1', gen_random_uuid(), 'partial', false)$$, '%not_found%');
update edra_private.dev_cli_grants set revoked_at = now() where id = pg_temp.id('grant');
select pg_temp.expect_error($$select pg_temp.progress('k8', 's1', gen_random_uuid(), 'partial', false)$$, '%unauthorized%');
update edra_private.dev_cli_grants set revoked_at = null where id = pg_temp.id('grant');

-- Multi-academy grants: one consent and one token cover several of the developer's ready runs, one row per run.
create function pg_temp.open_runs(label text, runs text[]) returns text language sql as $$
  select public.dev_cli_grant_open_runs(pg_temp.id(label), pg_temp.id('dev'), 'abcdefghijklmnopqrst', pg_temp.id('session'),
    'http://127.0.0.1:51234/callback', pg_temp.challenge(label), pg_temp.h(label || ':code'),
    (select jsonb_agg(jsonb_build_object('grant_id', case when o = 1 then pg_temp.id(label) else pg_temp.id(label || '-' || r) end,
      'run_id', pg_temp.id(r), 'sealed_token', 'v1.sealed.' || r) order by o) from unnest(runs) with ordinality u(r, o)),
    now() + interval '50 minutes') $$;
create function pg_temp.members(label text) returns jsonb language sql as $$
  select public.dev_cli_grant_members(pg_temp.id(label), pg_temp.h(label || ':token'), 'abcdefghijklmnopqrst') $$;
create function pg_temp.member_academies(label text) returns text[] language sql as $$
  select coalesce(array_agg(m->>'academy_id' order by o), '{}') from jsonb_array_elements(pg_temp.members(label)) with ordinality x(m, o) $$;

select pg_temp.check(pg_temp.open_runs('m2', array['run', 'run-other-dev']) = 'run_unavailable', 'one unavailable run refuses the whole consent');
select pg_temp.check(not exists (select 1 from edra_private.dev_cli_grants where id in (pg_temp.id('m2'), pg_temp.id('m2-run-other-dev'))), 'a refused consent opens nothing');
select pg_temp.check(pg_temp.open_runs('m3', array['run', 'run']) = 'invalid_request', 'a run is selected once');
select pg_temp.check(public.dev_cli_grant_open_runs(pg_temp.id('m4'), pg_temp.id('owner'), 'abcdefghijklmnopqrst', pg_temp.id('owner-session'),
  'http://127.0.0.1:51234/callback', pg_temp.challenge('m4'), pg_temp.h('m4:code'),
  jsonb_build_array(jsonb_build_object('grant_id', pg_temp.id('m4'), 'run_id', pg_temp.id('run'), 'sealed_token', 'v1.sealed')),
  now() + interval '50 minutes') = 'not_allowed', 'an ordinary academy owner cannot open a multi-academy grant');
select pg_temp.check(public.dev_cli_grant_open_runs(pg_temp.id('m4'), pg_temp.id('dev'), 'abcdefghijklmnopqrst', pg_temp.id('session'),
  'http://127.0.0.1:51234/callback', pg_temp.challenge('m4'), pg_temp.h('m4:code'),
  jsonb_build_array(jsonb_build_object('grant_id', pg_temp.id('m4-run-b'), 'run_id', pg_temp.id('run-b'), 'sealed_token', 'v1.sealed')),
  now() + interval '50 minutes') = 'invalid_request', 'the first run uses the primary grant ID');

select pg_temp.check(pg_temp.open_runs('m1', array['run', 'run-b']) = 'opened', 'one consent opens both academies');
select pg_temp.check((select count(*) = 1 from edra_private.dev_cli_grants where id = pg_temp.id('m1-run-b') and parent_id = pg_temp.id('m1')
  and sealed_token = 'v1.sealed.run-b'), 'the second academy is a child row with its own sealed token');
select pg_temp.check(public.dev_cli_grant_exchange(pg_temp.id('m1-run-b'), pg_temp.h('m1:code'), pg_temp.challenge('m1'),
  'http://127.0.0.1:51234/callback', pg_temp.h('m1:token')) is null, 'a child row is never redeemed on its own');
select pg_temp.check(pg_temp.members('m1') = '[]'::jsonb, 'an unredeemed grant has no members');
select pg_temp.check(jsonb_array_length(public.dev_cli_grant_exchange(pg_temp.id('m1'), pg_temp.h('m1:code'), pg_temp.challenge('m1'),
  'http://127.0.0.1:51234/callback', pg_temp.h('m1:token'))->'runs') = 2, 'the exchange reports both academies');
select pg_temp.check(pg_temp.member_academies('m1') = array[pg_temp.id('academy')::text, pg_temp.id('academy-b')::text], 'members list both academies, primary first');
select pg_temp.check(public.dev_cli_grant_members(pg_temp.id('m1-run-b'), pg_temp.h('m1:token'), 'abcdefghijklmnopqrst') = '[]'::jsonb,
  'the credential must name the primary row');
select pg_temp.check(public.dev_cli_grant_members(pg_temp.id('m1'), pg_temp.h('wrong'), 'abcdefghijklmnopqrst') = '[]'::jsonb
  and public.dev_cli_grant_members(pg_temp.id('m1'), pg_temp.h('m1:token'), 'zyxwvutsrqponmlkjihg') = '[]'::jsonb, 'another token or project sees nothing');
select pg_temp.check(public.dev_cli_grant_state(pg_temp.id('m1-run-b'), pg_temp.h('m1:token'), 'abcdefghijklmnopqrst')->>'academy_id' = pg_temp.id('academy-b')::text,
  'each row is live on its own for its academy');
-- Scoped operations keep their per-run checks: the row for run-b refuses run's students; the row for run accepts them.
select pg_temp.expect_error($$select public.dev_lesson_progress(pg_temp.id('m1-run-b'), pg_temp.h('m1:token'), 'abcdefghijklmnopqrst', pg_temp.id('k8'),
  pg_temp.id('rec-s1'), gen_random_uuid(), 'partial', false)$$, '%unregistered_student%');
select pg_temp.expect_error($$select public.dev_lesson_progress(pg_temp.id('m1'), pg_temp.h('m1:token'), 'abcdefghijklmnopqrst', pg_temp.id('k8'),
  pg_temp.id('rec-s1'), gen_random_uuid(), 'partial', false)$$, '%not_found%');
-- A key used in one academy is refused in another instead of replaying that academy's receipt.
insert into edra_private.dev_cli_writes (developer_id, grant_id, run_id, request_key, operation, target, fingerprint, receipt)
values (pg_temp.id('dev'), pg_temp.id('m1'), pg_temp.id('run'), pg_temp.id('mk'), 'lesson-progress', '{}', repeat('a', 32), '{"ok":true}');
select pg_temp.check((edra_private.dev_cli_replay(jsonb_build_object('developer_id', pg_temp.id('dev'), 'run_id', pg_temp.id('run')), pg_temp.id('mk'),
  'lesson-progress', repeat('a', 32))->>'replayed')::boolean, 'an identical retry in the same academy replays');
select pg_temp.expect_error($$select edra_private.dev_cli_replay(jsonb_build_object('developer_id', pg_temp.id('dev'), 'run_id', pg_temp.id('run-b')),
  pg_temp.id('mk'), 'lesson-progress', repeat('a', 32))$$, '%idempotency_conflict%');
-- Each academy's authority is evaluated on its own; developer access, the session and revocation cover the family.
update edra_private.dev_runs set state = 'failed' where id = pg_temp.id('run-b');
select pg_temp.check(pg_temp.member_academies('m1') = array[pg_temp.id('academy')::text], 'a run that is not ready drops out of the grant');
update edra_private.dev_runs set state = 'ready' where id = pg_temp.id('run-b');
update edra_private.dev_runs set state = 'failed' where id = pg_temp.id('run');
select pg_temp.check(pg_temp.member_academies('m1') = array[pg_temp.id('academy-b')::text], 'the other academies stay available when the primary run is not ready');
update edra_private.dev_runs set state = 'ready' where id = pg_temp.id('run');
delete from edra_private.dev_developers where user_id = pg_temp.id('dev');
select pg_temp.check(pg_temp.members('m1') = '[]'::jsonb, 'removing developer access ends every academy');
insert into edra_private.dev_developers(user_id) values (pg_temp.id('dev'));
select pg_temp.check(jsonb_array_length(pg_temp.members('m1')) = 2, 'the multi-academy grant is live again');
select public.dev_cli_grant_revoke(pg_temp.id('m1-run-b'), pg_temp.h('wrong'));
select public.dev_cli_grant_revoke(pg_temp.id('m1'), pg_temp.h('m1:token'));
select pg_temp.check(pg_temp.members('m1') = '[]'::jsonb
  and public.dev_cli_grant_state(pg_temp.id('m1-run-b'), pg_temp.h('m1:token'), 'abcdefghijklmnopqrst') is null, 'logout revokes every academy');

-- ---------------------------------------------------------------------------------------------
-- Paper-exam fixtures. exam: closed paper exam with three Written Work questions; s3 has an announced result.

select pg_temp.act('owner');
select public.create_exam(pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id(x), jsonb_build_object(
  'title', 'Paper ' || x, 'audience', 'level', 'level_id', 'preparatory-3', 'time_limit_minutes', 30, 'parts', jsonb_build_array(
    jsonb_build_object('title', 'Written', 'kind', 'written_work', 'questions', jsonb_build_array(
      jsonb_build_object('prompt', 'Q1', 'max_score', '4'), jsonb_build_object('prompt', 'Q2', 'max_score', '3'),
      jsonb_build_object('prompt', 'Q3', 'max_score', '2'))))))
from unnest(array['exam', 'open-exam']) x;
select public.create_exam(pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('mixed-exam'), jsonb_build_object(
  'title', 'Mixed', 'audience', 'level', 'level_id', 'preparatory-3', 'time_limit_minutes', 30, 'parts', jsonb_build_array(
    jsonb_build_object('title', 'Sheet', 'kind', 'question_sheet', 'questions', jsonb_build_array(jsonb_build_object('prompt', 'Pick', 'max_score', '1',
      'choices', jsonb_build_array(jsonb_build_object('label', 'A', 'is_correct', true), jsonb_build_object('label', 'B'))))),
    jsonb_build_object('title', 'Written', 'kind', 'written_work', 'questions', jsonb_build_array(jsonb_build_object('prompt', 'W', 'max_score', '2'))))));
select pg_temp.act('owner-b');
select public.create_exam(pg_temp.id('academy-b'), pg_temp.id('year-b'), pg_temp.id('b-exam'), jsonb_build_object(
  'title', 'B', 'audience', 'level', 'level_id', 'preparatory-3', 'time_limit_minutes', 30, 'parts', jsonb_build_array(
    jsonb_build_object('title', 'Written', 'kind', 'written_work', 'questions', jsonb_build_array(jsonb_build_object('prompt', 'Q', 'max_score', '2'))))));
insert into cli_ids(name, id) select 'q' || row_number() over (order by q.position), q.id from public.exam_questions q where q.exam_id = pg_temp.id('exam');
-- s3's official result, announced while the exam was open.
update public.exams set opens_at = now() - interval '1 minute', closes_at = now() + interval '1 hour', actual_closes_at = now() + interval '62 minutes'
where id in (pg_temp.id('exam'), pg_temp.id('open-exam'), pg_temp.id('mixed-exam'), pg_temp.id('b-exam'));
select pg_temp.act('owner');
select public.confirm_exam_physical(pg_temp.id('academy'), pg_temp.id('exam'), pg_temp.id('rec-s3'), 0, gen_random_uuid());
select public.save_exam_marks(pg_temp.id('academy'), pg_temp.id('exam'), pg_temp.id('rec-s3'),
  (select version from public.exam_work where exam_id = pg_temp.id('exam') and annual_student_record_id = pg_temp.id('rec-s3')),
  jsonb_build_object('marks', (select jsonb_agg(jsonb_build_object('question_id', id, 'score', '1')) from cli_ids where name in ('q1', 'q2', 'q3'))), gen_random_uuid());
select public.announce_exam_results(pg_temp.id('academy'), pg_temp.id('exam'), (select scoring_revision from public.exams where id = pg_temp.id('exam')),
  jsonb_build_array(jsonb_build_object('annual_student_record_id', pg_temp.id('rec-s3'), 'expected_version',
    (select version from public.exam_work where exam_id = pg_temp.id('exam') and annual_student_record_id = pg_temp.id('rec-s3')))), gen_random_uuid());
create temporary table official as
select id, revision, total, content_hash from public.exam_result_publications where exam_id = pg_temp.id('exam');
select pg_temp.check((select count(*) from official) = 1, 's3 has one official result');
-- Close the historical windows (five to one day ago) with settled closures; open-exam stays open.
update public.exams set opens_at = now() - interval '5 days', closes_at = now() - interval '1 day', actual_closes_at = now() - interval '1 day' + interval '2 minutes'
where id in (pg_temp.id('exam'), pg_temp.id('mixed-exam'), pg_temp.id('b-exam'));
insert into public.exam_closures(exam_id, academy_id, closed_at, settled_at)
select id, academy_id, actual_closes_at, actual_closes_at from public.exams where id in (pg_temp.id('exam'), pg_temp.id('mixed-exam'), pg_temp.id('b-exam'));
reset role;
select set_config('request.jwt.claim.sub', '', true);

create temporary table received as select now() - interval '3 days' as at;
-- Preview: exact target and intended state, nothing written.
select pg_temp.check((pg_temp.fixture('k1', 'paper-exam-unmarked', 'exam', 's1', (select at from received), '[]', false))->>'outcome' = 'preview', 'preview');
select pg_temp.check((pg_temp.fixture('k1', 'paper-exam-unmarked', 'exam', 's1', (select at from received), '[]', false))->'intended'->>'unmarked_questions' = '3', 'preview intended state');
select pg_temp.check(not exists (select 1 from public.exam_work where exam_id = pg_temp.id('exam') and annual_student_record_id = pg_temp.id('rec-s1')), 'preview wrote nothing');
-- Refusals.
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-unmarked', 'b-exam', 's1', (select at from received), '[]', true)$$, '%not_found%');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-unmarked', 'exam', 'real', (select at from received), '[]', true)$$, '%unregistered_student%');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-unmarked', 'exam', 'b', (select at from received), '[]', true)$$, '%unregistered_student%');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-unmarked', 'open-exam', 's1', (select at from received), '[]', true)$$, '%exam_not_closed%');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-unmarked', 'mixed-exam', 's1', (select at from received), '[]', true)$$, '%not_paper_exam%');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-unmarked', 'exam', 's3', (select at from received), '[]', true)$$, '%existing_work%');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-unmarked', 'exam', 's1', now() - interval '6 days', '[]', true)$$, '%invalid_received_at%');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-unmarked', 'exam', 's1', now() - interval '12 hours', '[]', true)$$, '%invalid_received_at%');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-unmarked', 'exam', 's4', (select at from received), '[]', true)$$, '%invalid_received_at%');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-unmarked', 'exam', 's1', (select at from received),
  jsonb_build_array(jsonb_build_object('question_id', pg_temp.id('q1'), 'score', '1')), true)$$, '%invalid_marks%');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-partial', 'exam', 's1', (select at from received),
  (select jsonb_agg(jsonb_build_object('question_id', id, 'score', '1')) from cli_ids where name in ('q1', 'q2', 'q3')), true)$$, '%invalid_marks%');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-partial', 'exam', 's1', (select at from received),
  jsonb_build_array(jsonb_build_object('question_id', pg_temp.id('q3'), 'score', '2.5')), true)$$, '%invalid_marks%');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-partial', 'exam', 's1', (select at from received),
  jsonb_build_array(jsonb_build_object('question_id', gen_random_uuid(), 'score', '1')), true)$$, '%invalid_marks%');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-partial', 'exam', 's1', (select at from received),
  jsonb_build_array(jsonb_build_object('question_id', pg_temp.id('q1'), 'score', 1)), true)$$, '%validation%');
-- A refresh holding the run (its lock token) refuses the fixture.
update edra_private.dev_runs set lock_token = gen_random_uuid(), lock_expires_at = now() + interval '5 minutes' where id = pg_temp.id('run');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-unmarked', 'exam', 's1', (select at from received), '[]', true)$$, '%busy%');
update edra_private.dev_runs set lock_token = null, lock_expires_at = null where id = pg_temp.id('run');
-- Rollback: a failure after the work rows are written leaves nothing behind.
create function pg_temp.fail_marks() returns trigger language plpgsql as $$ begin raise exception 'injected failure'; end $$;
create trigger cli_fail_marks before insert on public.exam_marks for each row execute function pg_temp.fail_marks();
select pg_temp.expect_error($$select pg_temp.fixture('k2', 'paper-exam-partial', 'exam', 's2', (select at from received),
  jsonb_build_array(jsonb_build_object('question_id', pg_temp.id('q1'), 'score', '3')), true)$$, '%injected failure%');
drop trigger cli_fail_marks on public.exam_marks;
select pg_temp.check(not exists (select 1 from public.exam_work where exam_id = pg_temp.id('exam') and annual_student_record_id = pg_temp.id('rec-s2'))
  and not exists (select 1 from public.exam_submissions where exam_id = pg_temp.id('exam') and annual_student_record_id = pg_temp.id('rec-s2'))
  and not exists (select 1 from edra_private.dev_cli_writes where request_key = pg_temp.id('k2')), 'a failed fixture rolls back completely');

-- Unmarked variant.
create temporary table effects_before as select id from public.exam_result_effects where academy_id = pg_temp.id('academy');
create temporary table unmarked as select pg_temp.fixture('k1', 'paper-exam-unmarked', 'exam', 's1', (select at from received), '[]', true) as r;
select pg_temp.check((select r->>'outcome' = 'applied' and r->>'replayed' = 'false' from unmarked), 'unmarked applied');
select pg_temp.check((select w.accepted_source = 'physical' and w.published_revision = 0 from public.exam_work w
  where w.exam_id = pg_temp.id('exam') and w.annual_student_record_id = pg_temp.id('rec-s1')), 'accepted physical work, not announced');
select pg_temp.check((select s.submitted_at = (select at from received) and s.confirmed_by = pg_temp.id('dev') and s.reason = 'physical'
  from public.exam_submissions s where s.exam_id = pg_temp.id('exam') and s.annual_student_record_id = pg_temp.id('rec-s1')), 'historical receipt by the developer');
select pg_temp.check(not exists (select 1 from public.exam_marks where exam_id = pg_temp.id('exam') and annual_student_record_id = pg_temp.id('rec-s1')), 'all marks unset');
select pg_temp.check((select r->>'operation' = 'paper-exam-unmarked' and r->'student_state' is not null from unmarked), 'receipt carries the state');
select pg_temp.check((select developer_id = pg_temp.id('dev') and grant_id = pg_temp.id('grant') and run_id = pg_temp.id('run') and operation = 'paper-exam-unmarked'
  and target->>'exam_id' = pg_temp.id('exam')::text from edra_private.dev_cli_writes where request_key = pg_temp.id('k1')), 'audit records developer, run, scenario and target');
-- Identical retry replays; the same key with other input is refused; another key for the same target is existing work.
select pg_temp.check((select pg_temp.fixture('k1', 'paper-exam-unmarked', 'exam', 's1', (select at from received), '[]', true)->>'write_id') = (select r->>'write_id' from unmarked), 'identical retry replays the receipt');
select pg_temp.check(pg_temp.fixture('k1', 'paper-exam-unmarked', 'exam', 's1', (select at from received), '[]', true)->>'replayed' = 'true', 'replay is marked');
select pg_temp.expect_error($$select pg_temp.fixture('k1', 'paper-exam-unmarked', 'exam', 's2', (select at from received), '[]', true)$$, '%idempotency_conflict%');
select pg_temp.expect_error($$select pg_temp.fixture('k3', 'paper-exam-unmarked', 'exam', 's1', (select at from received), '[]', true)$$, '%existing_work%');
select pg_temp.check((select count(*) from public.exam_submissions where exam_id = pg_temp.id('exam') and annual_student_record_id = pg_temp.id('rec-s1')) = 1, 'one submission');

-- Partial variant: one of three Written Work questions scored, privately.
select pg_temp.check((pg_temp.fixture('k4', 'paper-exam-partial', 'exam', 's2', (select at from received),
  jsonb_build_array(jsonb_build_object('question_id', pg_temp.id('q2'), 'score', '2.5')), true))->>'outcome' = 'applied', 'partial applied');
select pg_temp.check((select string_agg(question_id::text || '=' || score, ',') from public.exam_marks where exam_id = pg_temp.id('exam') and annual_student_record_id = pg_temp.id('rec-s2'))
  = pg_temp.id('q2')::text || '=2.50', 'exactly the selected question is marked');
select pg_temp.check(not exists (select 1 from public.exam_result_publications where exam_id = pg_temp.id('exam') and annual_student_record_id in (pg_temp.id('rec-s1'), pg_temp.id('rec-s2'))), 'marks stay private');
-- Existing reads show both states; the official result is unchanged.
select pg_temp.act('owner');
select pg_temp.check(public.get_exam_student(pg_temp.id('academy'), pg_temp.id('exam'), pg_temp.id('rec-s1'))::text like '%physical%', 'staff read shows accepted physical work for s1');
select pg_temp.check(public.get_exam_student(pg_temp.id('academy'), pg_temp.id('exam'), pg_temp.id('rec-s2'))::text like '%2.5%', 'staff read shows the partial mark for s2');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.check((select count(*) from official) = (select count(*) from public.exam_result_publications p join official o using (id, revision, total, content_hash)
  where p.exam_id = pg_temp.id('exam')) and (select count(*) from public.exam_result_publications where exam_id = pg_temp.id('exam')) = 1, 'official results preserved');
select pg_temp.check(not exists (select 1 from public.exam_result_effects e where e.academy_id = pg_temp.id('academy') and e.id not in (select id from effects_before)
  and not exists (select 1 from edra_private.dev_effect_suppressions d where d.source_table = 'exam_result_effects' and d.effect_id = e.id)), 'new effects are suppressed');
select pg_temp.expect_error($$update edra_private.dev_cli_writes set receipt = '{}'$$, '%append-only%');

-- ---------------------------------------------------------------------------------------------
-- Lessons and progress

select pg_temp.act('owner');
select public.create_assignment(pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('work'), jsonb_build_object('title', 'Lesson work', 'audience', 'level',
  'level_id', 'preparatory-3', 'parts', jsonb_build_array(jsonb_build_object('title', 'Essay', 'kind', 'file_upload', 'questions',
    jsonb_build_array(jsonb_build_object('prompt', 'Explain', 'max_score', '5'))))));
select public.create_assignment(pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('other-work'), jsonb_build_object('title', 'Other level', 'audience', 'level',
  'level_id', 'secondary-1', 'parts', jsonb_build_array(jsonb_build_object('title', 'Essay', 'kind', 'file_upload', 'questions',
    jsonb_build_array(jsonb_build_object('prompt', 'Explain', 'max_score', '5'))))));
reset role;
select set_config('request.jwt.claim.sub', '', true);
create function pg_temp.lesson(key text, level text, assignments uuid[], apply boolean) returns jsonb language sql as $$
  select public.dev_lesson_create(pg_temp.id('grant'), pg_temp.h('grant:token'), 'abcdefghijklmnopqrst', pg_temp.id(key), level, 'Synthetic lesson',
    'Generated.', 7, '[{"title":"Intro","duration_seconds":300},{"title":"Deep dive","duration_seconds":600}]', assignments, apply) $$;
select pg_temp.check(pg_temp.lesson('k5', 'preparatory-3', array[pg_temp.id('work')], false)->>'outcome' = 'preview', 'lesson preview');
select pg_temp.expect_error($$select pg_temp.lesson('k5', 'secondary-9', '{}', true)$$, '%invalid_level%');
select pg_temp.expect_error($$select pg_temp.lesson('k5', 'preparatory-3', array[pg_temp.id('other-work')], true)$$, '%invalid_assessment%');
select pg_temp.expect_error($$select pg_temp.lesson('k5', 'preparatory-3', array[gen_random_uuid()], true)$$, '%invalid_assessment%');
create temporary table lesson as select pg_temp.lesson('k5', 'preparatory-3', array[pg_temp.id('work')], true) as r;
create function pg_temp.lesson_id() returns uuid language sql as $$ select (r->>'lesson_id')::uuid from pg_temp.lesson $$;
select pg_temp.check((select l.state = 'published' and l.published_revision = 1 and l.created_by = pg_temp.id('dev') from public.content_lessons l where l.id = pg_temp.lesson_id()), 'lesson published');
select pg_temp.check((select count(*) from public.content_assets where lesson_id = pg_temp.lesson_id() and placeholder and status = 'ready') = 2, 'placeholder videos');
select pg_temp.check(exists (select 1 from public.content_assessments where lesson_id = pg_temp.lesson_id() and assessment_id = pg_temp.id('work')), 'assignment attached');
select pg_temp.check(exists (select 1 from public.content_curriculum_placements where lesson_id = pg_temp.lesson_id()), 'lesson placed in the curriculum');
select pg_temp.check((pg_temp.lesson('k5', 'preparatory-3', array[pg_temp.id('work')], true))->>'replayed' = 'true', 'lesson retry replays');
select pg_temp.expect_error($$select pg_temp.lesson('k6', 'preparatory-3', array[pg_temp.id('work')], true)$$, '%invalid_assessment%');

-- Progress: s1 unopened -> partial -> completed -> unopened; s2 untouched; another level is not eligible.
select pg_temp.check(pg_temp.learning('s1', pg_temp.lesson_id())->>'completed' = '0', 'staff read lists the new lesson for s1');
create temporary table s2_before as select pg_temp.learning('s2', pg_temp.lesson_id()) as p,
  (select count(*) from edra_private.content_video_progress where annual_record_id = pg_temp.id('rec-s2')) as rows;
select pg_temp.expect_error($$select pg_temp.progress('k6', 'other-level', pg_temp.lesson_id(), 'partial', true)$$, '%unregistered_student%');
select pg_temp.expect_error($$select pg_temp.progress('k6', 'real', pg_temp.lesson_id(), 'partial', true)$$, '%unregistered_student%');
select pg_temp.check((pg_temp.progress('k6', 's1', pg_temp.lesson_id(), 'partial', false))->>'outcome' = 'preview', 'progress preview');
select pg_temp.check(not exists (select 1 from edra_private.content_video_progress where annual_record_id = pg_temp.id('rec-s1')), 'preview wrote nothing');
select pg_temp.progress('k6', 's1', pg_temp.lesson_id(), 'partial', true);
create temporary table partial as select n, i from jsonb_array_elements(pg_temp.learning('s1', pg_temp.lesson_id())->'items') with ordinality t(i, n);
select pg_temp.check((select (i->>'opened')::boolean and not (i->>'completed')::boolean and (i->>'watchedSeconds')::numeric = 120 from partial where n = 1)
  and (select not (i->>'opened')::boolean and (i->>'watchedSeconds')::numeric = 0 from partial where n = 2)
  and (select not (i->>'completed')::boolean from partial where n = 3) and (select count(*) from partial) = 3, 'partial: first video 40% watched, the rest unopened');
select pg_temp.check((select count(*) from edra_private.content_progress_sessions where annual_record_id = pg_temp.id('rec-s1') and lesson_id = pg_temp.lesson_id()) = 1, 'one playback session');
select pg_temp.progress('k7', 's1', pg_temp.lesson_id(), 'completed', true);
select pg_temp.check((select count(*) filter (where (i->>'completed')::boolean) from jsonb_array_elements(pg_temp.learning('s1', pg_temp.lesson_id())->'items') i) = 2, 'completed: both videos');
select pg_temp.check((pg_temp.progress('k7', 's1', pg_temp.lesson_id(), 'completed', true))->>'replayed' = 'true', 'progress retry replays');
select pg_temp.expect_error($$select pg_temp.progress('k7', 's1', pg_temp.lesson_id(), 'partial', true)$$, '%idempotency_conflict%');
select pg_temp.progress('k8', 's1', pg_temp.lesson_id(), 'unopened', true);
select pg_temp.check(not exists (select 1 from edra_private.content_video_progress where annual_record_id = pg_temp.id('rec-s1') and lesson_id = pg_temp.lesson_id())
  and not exists (select 1 from edra_private.content_progress_sessions where annual_record_id = pg_temp.id('rec-s1') and lesson_id = pg_temp.lesson_id()), 'unopened clears activity');
select pg_temp.check((select p::text from s2_before) = pg_temp.learning('s2', pg_temp.lesson_id())::text
  and (select rows from s2_before) = (select count(*) from edra_private.content_video_progress where annual_record_id = pg_temp.id('rec-s2')), 'another student is unaffected');
update public.content_lessons set state = 'draft' where id = pg_temp.lesson_id();
select pg_temp.expect_error($$select pg_temp.progress('k9', 's1', pg_temp.lesson_id(), 'partial', true)$$, '%not_published%');

select pg_temp.expect_error($$select public.dev_progress_timeline(pg_temp.id('grant'), pg_temp.h('grant:token'),
  'abcdefghijklmnopqrst', pg_temp.id('timeline'), pg_temp.id('rec-s1'), array[pg_temp.lesson_id()], true)$$, '%validation%');
select pg_temp.expect_error($$select public.dev_progress_timeline(pg_temp.id('grant'), pg_temp.h('grant:token'),
  'abcdefghijklmnopqrst', pg_temp.id('timeline'), pg_temp.id('rec-real'),
  array[pg_temp.id('l1'), pg_temp.id('l2'), pg_temp.id('l3'), pg_temp.id('l4')], true)$$, '%unregistered_student%');
select pg_temp.expect_error($$select public.dev_progress_retime(pg_temp.id('grant'), pg_temp.h('grant:token'),
  'abcdefghijklmnopqrst', pg_temp.id('retime'), pg_temp.id('rec-real'), pg_temp.lesson_id(), clock_timestamp(), true)$$,
  '%unregistered_student%');


-- ---------------------------------------------------------------------------------------------
-- Section artwork: open-year sections of the run's academy only; preview writes nothing; retries replay.

insert into public.content_curriculum_sections (id, academy_id, program_id, name) values
  (pg_temp.id('sec-a'), pg_temp.id('academy'), (select program_id from public.content_lessons where id = pg_temp.lesson_id()), 'Unit A'),
  (pg_temp.id('sec-b'), pg_temp.id('academy'), (select program_id from public.content_lessons where id = pg_temp.lesson_id()), 'Unit B');
insert into public.content_programs (id, academy_id, academic_year_id, level_id) values (pg_temp.id('program-b'), pg_temp.id('academy-b'), pg_temp.id('year-b'), 'preparatory-3');
insert into public.content_curriculum_sections (id, academy_id, program_id, name) values (pg_temp.id('sec-x'), pg_temp.id('academy-b'), pg_temp.id('program-b'), 'Other academy');
create function pg_temp.art(key text, sections jsonb, apply boolean) returns jsonb language sql as $$
  select public.dev_section_artwork(pg_temp.id('grant'), pg_temp.h('grant:token'), 'abcdefghijklmnopqrst', pg_temp.id(key), sections, apply) $$;
create function pg_temp.sec(label text, artwork text, color text) returns jsonb language sql as $$
  select jsonb_build_object('sectionId', pg_temp.id(label), 'artwork', artwork, 'color', color) $$;
create temporary table art_revision as select curriculum_revision as r from public.content_programs where id = (select program_id from public.content_lessons where id = pg_temp.lesson_id());

select pg_temp.check((pg_temp.art('art1', jsonb_build_array(pg_temp.sec('sec-a', 'physics/atom', null)), false))->>'outcome' = 'preview', 'artwork preview');
select pg_temp.check((select artwork is null from public.content_curriculum_sections where id = pg_temp.id('sec-a')), 'artwork preview wrote nothing');
select pg_temp.expect_error($$select pg_temp.art('art1', jsonb_build_array(pg_temp.sec('sec-x', 'physics/atom', null)), true)$$, '%not_found%');
select pg_temp.expect_error($$select pg_temp.art('art1', jsonb_build_array(pg_temp.sec('sec-a', null, '#2f6fe0')), true)$$, '%validation%');
select pg_temp.expect_error($$select pg_temp.art('art1', jsonb_build_array(pg_temp.sec('sec-a', 'Physics/Atom', null)), true)$$, '%validation%');
select pg_temp.expect_error($$select pg_temp.art('art1', jsonb_build_array(pg_temp.sec('sec-a', 'physics/atom', null), pg_temp.sec('sec-a', 'physics/orbit', null)), true)$$, '%validation%');
select pg_temp.expect_error($$select pg_temp.art('art1', '[]', true)$$, '%validation%');
select pg_temp.check((pg_temp.art('art1', jsonb_build_array(pg_temp.sec('sec-a', 'physics/atom', '#2f6fe0')), true))->>'replayed' = 'false', 'artwork applied');
select pg_temp.check((select artwork = 'physics/atom' and artwork_color = '#2f6fe0' from public.content_curriculum_sections where id = pg_temp.id('sec-a'))
  and (select artwork is null from public.content_curriculum_sections where id = pg_temp.id('sec-b'))
  and (select artwork is null from public.content_curriculum_sections where id = pg_temp.id('sec-x')), 'only the named section changed');
select pg_temp.check((select curriculum_revision > (select r from art_revision) from public.content_programs where id = (select program_id from public.content_lessons where id = pg_temp.lesson_id())), 'the program revision advances');
select pg_temp.check((pg_temp.art('art1', jsonb_build_array(pg_temp.sec('sec-a', 'physics/atom', '#2f6fe0')), true))->>'replayed' = 'true', 'artwork retry replays');
select pg_temp.expect_error($$select pg_temp.art('art1', jsonb_build_array(pg_temp.sec('sec-a', 'physics/orbit', null)), true)$$, '%idempotency_conflict%');
select pg_temp.art('art2', jsonb_build_array(pg_temp.sec('sec-a', null, null)), true);
select pg_temp.check((select artwork is null and artwork_color is null from public.content_curriculum_sections where id = pg_temp.id('sec-a')), 'artwork cleared');
select pg_temp.check((select count(*) = 2 from edra_private.dev_cli_writes where operation = 'section-artwork'), 'artwork writes are audited');

-- ---------------------------------------------------------------------------------------------
-- Multi-academy shared synthetic student linking: requires both runs in the same grant family, creates
-- profile + annual record + shared registry row atomically, replays idempotently, and preserves per-run scoping.
savepoint shared_student_cli;
insert into cli_ids(name) values ('run-c'), ('academy-c'), ('year-c'), ('group-c'), ('owner-c'), ('g-multi-1'), ('g-multi-2'), ('k-link-1'), ('k-link-2');
insert into auth.users(id, phone) values (pg_temp.id('owner-c'), '201073359901');
insert into public.academies(id, name, slug, icon, subject, created_by) values (pg_temp.id('academy-c'), 'CLI C', 'cli-c-' || pg_temp.id('academy-c'), 'school', 'Math', pg_temp.id('owner-c'));
insert into public.academy_memberships(academy_id, user_id, role, created_by) values
  (pg_temp.id('academy-c'), pg_temp.id('owner-c'), 'owner', pg_temp.id('owner-c')),
  (pg_temp.id('academy-c'), pg_temp.id('dev'), 'instructor', pg_temp.id('owner-c'));
update public.academic_years set id = pg_temp.id('year-c') where academy_id = pg_temp.id('academy-c');
insert into public.academy_levels(academy_id, level_id, sort_order) values (pg_temp.id('academy-c'), 'preparatory-3', 1);
insert into public.groups(id, academy_id, academic_year_id, level_id, name) values (pg_temp.id('group-c'), pg_temp.id('academy-c'), pg_temp.id('year-c'), 'preparatory-3', 'Prep 3 C');
insert into edra_private.dev_runs(id, project_ref, recipe_version, seed, reference_date, student_count, scenario_hash, developer_id, academy_id, state, ready_at)
values (pg_temp.id('run-c'), 'abcdefghijklmnopqrst', 'edra-dev-v8', 'c', current_date, 20, repeat('f', 64), pg_temp.id('dev'), pg_temp.id('academy-c'), 'ready', now());
insert into edra_private.dev_contacts(phone, run_id, logical_id, purpose) values ('+201073359901', pg_temp.id('run-c'), 'account:staff:owner', 'login');
insert into edra_private.dev_accounts(run_id, logical_id, kind, display_name, phone, user_id, credential_ciphertext, state)
values (pg_temp.id('run-c'), 'account:staff:owner', 'owner', 'Owner C', '+201073359901', pg_temp.id('owner-c'), 'v1.a.b.c', 'loaded');

-- Open and exchange a multi-academy CLI grant covering run (source) and run-c (target).
select pg_temp.check(public.dev_cli_grant_open_runs(
  pg_temp.id('g-multi-1'), pg_temp.id('dev'), 'abcdefghijklmnopqrst', pg_temp.id('dev-session'),
  'http://127.0.0.1:51234/callback', pg_temp.challenge('multi'), pg_temp.h('multi:code'),
  jsonb_build_array(
    jsonb_build_object('grant_id', pg_temp.id('g-multi-1'), 'run_id', pg_temp.id('run'), 'sealed_token', 'v1.m1'),
    jsonb_build_object('grant_id', pg_temp.id('g-multi-2'), 'run_id', pg_temp.id('run-c'), 'sealed_token', 'v1.m2')
  ), now() + interval '30 minutes') = 'opened', 'multi-academy grant opens for shared student');
select pg_temp.check(public.dev_cli_grant_exchange(
  pg_temp.id('g-multi-1'), pg_temp.h('multi:code'), pg_temp.challenge('multi'),
  'http://127.0.0.1:51234/callback', pg_temp.h('multi:token')) is not null, 'multi-academy grant exchanges');

-- Preview writes nothing; same academy and ungranted source academy are refused.
select pg_temp.check(public.dev_shared_student_link(
  pg_temp.id('g-multi-2'), pg_temp.h('multi:token'), 'abcdefghijklmnopqrst', null,
  pg_temp.id('run'), pg_temp.id('rec-s1'), 'account:student:shared-01',
  'preparatory-3', null, 'in_person', pg_temp.id('group-c'), null, false)->>'outcome' = 'preview', 'shared student preview');
select pg_temp.check(not exists (select 1 from edra_private.dev_accounts where run_id = pg_temp.id('run-c') and logical_id = 'account:student:shared-01'), 'shared student preview wrote nothing');
select pg_temp.expect_error($$select public.dev_shared_student_link(
  pg_temp.id('g-multi-2'), pg_temp.h('multi:token'), 'abcdefghijklmnopqrst', pg_temp.id('k-link-1'),
  pg_temp.id('run-c'), pg_temp.id('rec-s1'), 'account:student:shared-01',
  'preparatory-3', null, 'in_person', pg_temp.id('group-c'), null, true)$$, '%same_academy%');
select pg_temp.expect_error($$select public.dev_shared_student_link(
  pg_temp.id('g-multi-2'), pg_temp.h('multi:token'), 'abcdefghijklmnopqrst', pg_temp.id('k-link-1'),
  pg_temp.id('run-b'), pg_temp.id('rec-b'), 'account:student:shared-01',
  'preparatory-3', null, 'in_person', pg_temp.id('group-c'), null, true)$$, '%academy_unavailable%');

-- Apply, verify per-run target isolation, and verify idempotent replay and conflict refusal.
create temporary table linked_shared as
select public.dev_shared_student_link(
  pg_temp.id('g-multi-2'), pg_temp.h('multi:token'), 'abcdefghijklmnopqrst', pg_temp.id('k-link-1'),
  pg_temp.id('run'), pg_temp.id('rec-s1'), 'account:student:shared-01',
  'preparatory-3', null, 'in_person', pg_temp.id('group-c'), null, true) as r;
select pg_temp.check((select r->>'outcome' = 'applied' and r->>'replayed' = 'false' from linked_shared), 'shared student linked');
select pg_temp.check(public.dev_run_student(pg_temp.id('run-c'), (select (r->>'studentRecordId')::uuid from linked_shared))->>'shared' = 'true', 'target run accepts shared student record');
select pg_temp.check(public.dev_run_student(pg_temp.id('run'), (select (r->>'studentRecordId')::uuid from linked_shared)) is null, 'source run refuses target academy record id');
select pg_temp.check(public.dev_run_student(pg_temp.id('run-c'), pg_temp.id('rec-s1')) is null, 'target run refuses source academy record id');
select pg_temp.check(public.dev_shared_student_link(
  pg_temp.id('g-multi-2'), pg_temp.h('multi:token'), 'abcdefghijklmnopqrst', pg_temp.id('k-link-1'),
  pg_temp.id('run'), pg_temp.id('rec-s1'), 'account:student:shared-01',
  'preparatory-3', null, 'in_person', pg_temp.id('group-c'), null, true)->>'replayed' = 'true', 'shared student retry replays');
select pg_temp.expect_error($$select public.dev_shared_student_link(
  pg_temp.id('g-multi-2'), pg_temp.h('multi:token'), 'abcdefghijklmnopqrst', pg_temp.id('k-link-2'),
  pg_temp.id('run'), pg_temp.id('rec-s1'), 'account:student:shared-02',
  'preparatory-3', null, 'in_person', pg_temp.id('group-c'), null, true)$$, '%existing_student%');
rollback to savepoint shared_student_cli;

rollback;
