// Emit a rollback-only integration fixture for db-ci.sh's disposable GitHub runner database.
// This script does not connect anywhere and needs no credentials or npm dependencies.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildScenario } from "./scenario.mjs";
import { jsonLiteral } from "./connection.mjs";
import { scenarioAccounts, scenarioHash } from "./registry.mjs";
import { expectedCounts, OPTIONAL_COUNTS } from "./verify.mjs";
import { loadScript } from "./load-script.mjs";
import { lockReadySql, refreshBody, refreshDocument } from "./refresh-sql.mjs";

if (process.env.GITHUB_ACTIONS !== "true" || process.env.RUNNER_ENVIRONMENT !== "github-hosted") {
  throw new Error("Development academy database fixture is restricted to the disposable GitHub Actions database job.");
}
// "refresh" loads edra-dev-v7, then refreshes that academy in place to edra-dev-v8 keeping its people.
const recipe = process.argv[2];
if (!["edra-dev-v3", "edra-dev-v4", "edra-dev-v5", "edra-dev-v6", "edra-dev-v7", "edra-dev-v8", "refresh"].includes(recipe)) throw new Error("Specify a supported fixture recipe.");
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Cairo" }).format(new Date());
const year = Number(today.slice(0, 4)) - (today.slice(5) < "08-16" ? 1 : 0);
const refresh = recipe === "refresh";
const scenario = buildScenario({ recipeVersion: refresh ? "edra-dev-v7" : recipe, referenceDate: `${year}-11-27` });
const runId = "d0e50000-0000-4000-8000-000000000001";
const developerId = "d0e50000-0000-4000-8000-000000000002";
const lockToken = "d0e50000-0000-4000-8000-000000000003";
const accounts = scenarioAccounts(scenario, runId);
const readSql = (name) => readFileSync(fileURLToPath(new URL(`./sql/${name}.sql`, import.meta.url)), "utf8");
const verify = readSql("verify").replace("with run as (", "create temp table fixture_report on commit drop as\nwith run as (");

process.stdout.write(`begin;
select set_config('edra.dev_run', '${runId}', true);
insert into auth.users (id, raw_user_meta_data) values ('${developerId}', '{"full_name":"Fixture Developer"}');
insert into edra_private.dev_developers (user_id) values ('${developerId}');
create temp table fixture_accounts on commit drop as select value as account from jsonb_array_elements(${jsonLiteral(accounts)});
insert into auth.users (id, phone, raw_user_meta_data)
select (account->>'userId')::uuid, ltrim(account->>'phone', '+'), jsonb_build_object('full_name', account->>'displayName')
from fixture_accounts;
create temp table fx on commit drop as select ${jsonLiteral({ lockToken, scenarioHash: scenarioHash(scenario), academySlug: "edra-fixture", scenario })} as doc;
insert into edra_private.dev_runs (id, project_ref, recipe_version, seed, reference_date, student_count, scenario_hash,
  developer_id, state, lock_token, lock_expires_at)
select '${runId}'::uuid, 'abcdefghijklmnopqrst', doc->'scenario'->'config'->>'recipeVersion', doc->'scenario'->'config'->>'seed',
  (doc->'scenario'->'config'->>'referenceDate')::date, (doc->'scenario'->'config'->>'studentCount')::integer,
  doc->>'scenarioHash', '${developerId}'::uuid, 'loading', '${lockToken}'::uuid, now() + interval '30 minutes' from fx;
insert into edra_private.dev_contacts (phone, run_id, logical_id, purpose)
select account->>'phone', '${runId}'::uuid, account->>'logicalId', 'login' from fixture_accounts
union all select account->>'parentPhone', '${runId}'::uuid, account->>'logicalId', 'parent'
from fixture_accounts where account->>'parentPhone' is not null;
insert into edra_private.dev_accounts (run_id, logical_id, kind, display_name, phone, user_id, credential_ciphertext, state)
select '${runId}'::uuid, account->>'logicalId', account->>'kind', account->>'displayName', account->>'phone',
  (account->>'userId')::uuid, 'fixture-only-unused-credential', 'created' from fixture_accounts;
${loadScript()}
${verify}
do $assert$
declare report jsonb := (select result from fixture_report); expected jsonb := ${jsonLiteral(expectedCounts(scenario))};
  entry record; result_row jsonb; student_record uuid; content jsonb; expected_complete boolean;
begin
  if report->'failures' <> '[]'::jsonb or report->'baseline_failures' <> '[]'::jsonb then
    raise exception 'development fixture verification failed: %, %', report->'failures', report->'baseline_failures';
  end if;
  for entry in select * from jsonb_each(expected) loop
    -- Counts of schema this database may not have (the student progress finishes) are null there.
    if entry.key = any (array[${[...OPTIONAL_COUNTS].map((k) => `'${k}'`).join(", ")}]::text[])
      and jsonb_typeof(report->'counts'->entry.key) = 'null' then continue; end if;
    if report->'counts'->entry.key is distinct from entry.value then
      raise exception 'development fixture %: expected %, got %', entry.key, entry.value, report->'counts'->entry.key;
    end if;
  end loop;
  for result_row in select value from fx cross join lateral jsonb_array_elements(doc->'scenario'->'examResults')
    where value->>'receivedAt' is not null loop
    select record_id into strict student_record from fx_students where sid = result_row->>'studentId';
    content := edra_private.exam_result_content(pg_temp.rid(result_row->>'examId'), student_record);
    expected_complete := result_row->>'state' in ('announced', 'marked_private');
    if content is null or (content->>'complete')::boolean is distinct from expected_complete
      or (result_row->>'total' is not null and (content->>'total')::numeric <> (result_row->>'total')::numeric) then
      raise exception 'development fixture exam scoring differs from scenario';
    end if;
  end loop;
  for result_row in select value from fx cross join lateral jsonb_array_elements(doc->'scenario'->'assignmentResults')
    where value->>'state' in ('announced','late_announced') loop
    select record_id into strict student_record from fx_students where sid = result_row->>'studentId';
    if not exists (select 1 from public.assignment_result_publications p
      where p.assignment_id = pg_temp.rid(result_row->>'assignmentId') and p.annual_student_record_id = student_record
        and p.total = (result_row->>'total')::numeric) then
      raise exception 'development fixture assignment publication differs from scenario';
    end if;
  end loop;
  if report->'counts'->'effects' <> report->'counts'->'effects_suppressed' then
    raise exception 'development fixture effect suppression is incomplete';
  end if;
  if (report->'projections'->'staff'->>'past_sessions')::integer <> least(${scenario.sessions.length},100)
    or jsonb_array_length(report->'projections'->'student'->'my_exams'->'items') = 0 then
    raise exception 'development fixture staff/student projections are incomplete';
  end if;
end;
$assert$;
${refresh ? refreshScript() : ""}
rollback;
`);

// The v7 run becomes ready, then is refreshed in place to v8. Each step runs the CLI's exact transaction body.
function refreshScript() {
  const target = buildScenario({ recipeVersion: "edra-dev-v8", referenceDate: `${year}-11-27`, identity: "edra-dev-v7" });
  const base = { runId, refreshId: "d0e50000-0000-4000-8000-000000000010", expectedHash: scenarioHash(scenario), projectRef: "abcdefghijklmnopqrst", academySlug: "edra-fixture" };
  const ctx = { ...base, lockToken: "d0e50000-0000-4000-8000-000000000011", scenario: target, hash: scenarioHash(target) };
  const other = "d0e50000-0000-4000-8000-000000000020";
  const dropFixtures = `do $$ declare t text; begin
  for t in select c.relname from pg_class c where c.relnamespace = pg_my_temp_schema() and c.relkind = 'r'
    and (c.relname like 'fx%' or c.relname in ('refresh_report')) loop execute format('drop table pg_temp.%I', t); end loop;
end $$;`;
  // The document is embedded once; each step copies it, the faulty one with a session starter that is not a
  // generated staff account (the load fails after the purge), the repeated one expecting the new hash.
  const document = (expr) => `create temp table fx on commit drop as select ${expr} as doc from refresh_document;`;
  const mustFail = (label, body) => `\\set ON_ERROR_STOP 0
${body}
\\set ON_ERROR_STOP 1
\\if :ERROR
rollback to savepoint ${label};
\\else
do $$ begin raise exception 'development fixture: % unexpectedly succeeded', '${label}'; end $$;
\\endif`;
  return `-- In-place refresh -------------------------------------------------------------------------------------
create function pg_temp.academy_rows(p uuid) returns jsonb language plpgsql as $$
declare t regclass; n bigint; result jsonb := '{}';
begin
  for t in select c.oid::regclass from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'academy_id' and not a.attisdropped
    where c.relkind in ('r', 'p') and not c.relispartition
      and c.relnamespace in ('public'::regnamespace, 'edra_private'::regnamespace, 'edra_auth'::regnamespace) order by 1 loop
    execute format('select count(*) from %s where academy_id = %L', t, p) into n;
    if n > 0 then result := result || jsonb_build_object(t::text, n); end if;
  end loop;
  return result;
end $$;
create temp table refresh_document on commit drop as select ${jsonLiteral(JSON.parse(refreshDocument(ctx)))} as doc;
update edra_private.dev_runs set state = 'ready', ready_at = now(), lock_token = null, lock_expires_at = null where id = '${runId}';
-- An unrelated academy that the refresh must not touch.
insert into public.academies (id, name, created_by, slug, icon, subject) values ('${other}', 'Fixture Other Academy', '${developerId}', 'fixture-other', 'school', 'Math');
create temp table refresh_before on commit drop as select
  (select academy_id from edra_private.dev_runs where id = '${runId}') as academy_id,
  pg_temp.academy_rows((select academy_id from edra_private.dev_runs where id = '${runId}')) as academy_rows,
  pg_temp.academy_rows('${other}') as other_rows,
  (select to_jsonb(a) - 'updated_at' from public.academies a join edra_private.dev_runs r on r.academy_id = a.id where r.id = '${runId}') as academy,
  (select jsonb_agg(jsonb_build_array(logical_id, user_id, phone, credential_ciphertext, annual_student_record_id,
    (select x.academy_student_profile_id from public.annual_student_records x where x.id = annual_student_record_id)) order by logical_id)
    from edra_private.dev_accounts where run_id = '${runId}') as accounts;

-- A held lock refuses a second refresh, and a stale expected hash cannot lock.
update edra_private.dev_runs set lock_token = '${ctx.lockToken}', lock_expires_at = now() + interval '30 minutes' where id = '${runId}';
do $$ declare n integer; begin
  with taken as (${lockReadySql(runId, "d0e50000-0000-4000-8000-000000000012", ctx.expectedHash).replace(/;\s*$/, "")}) select count(*) into n from taken;
  if n <> 0 then raise exception 'development fixture: a held refresh lock was taken twice'; end if;
end $$;
update edra_private.dev_runs set lock_token = null, lock_expires_at = null where id = '${runId}';
do $$ declare n integer; begin
  with taken as (${lockReadySql(runId, ctx.lockToken, "0".repeat(64)).replace(/;\s*$/, "")}) select count(*) into n from taken;
  if n <> 0 then raise exception 'development fixture: a stale expected hash locked the run'; end if;
  with taken as (${lockReadySql(runId, ctx.lockToken, ctx.expectedHash).replace(/;\s*$/, "")}) select count(*) into n from taken;
  if n <> 1 then raise exception 'development fixture: the refresh lock was not taken'; end if;
end $$;

-- A refresh that fails after emptying the academy leaves the previous dataset exactly as it was.
savepoint faulty;
${dropFixtures}
${document(`jsonb_set(doc, '{scenario,sessions,0,startedById}', '"missing-staff"')`)}
${mustFail("faulty", refreshBody(ctx))}
do $$ begin
  if pg_temp.academy_rows((select academy_id from refresh_before)) <> (select academy_rows from refresh_before)
    or (select scenario_hash from edra_private.dev_runs where id = '${runId}') <> '${ctx.expectedHash}' then
    raise exception 'development fixture: a failed refresh changed the previous dataset';
  end if;
end $$;

-- The refresh: same academy, slug and accounts; the v8 history verified inside the transaction.
${dropFixtures}
${document("doc")}
${refreshBody(ctx)}
do $$ declare b refresh_before; begin
  select * into b from refresh_before;
  if (select to_jsonb(a) - 'updated_at' from public.academies a where a.id = b.academy_id) <> b.academy
    or (select jsonb_agg(jsonb_build_array(logical_id, user_id, phone, credential_ciphertext, annual_student_record_id,
      (select x.academy_student_profile_id from public.annual_student_records x where x.id = annual_student_record_id)) order by logical_id)
      from edra_private.dev_accounts where run_id = '${runId}') <> b.accounts then
    raise exception 'development fixture: refresh changed the academy row, accounts or student record IDs';
  end if;
  if exists (select 1 from edra_private.dev_accounts where run_id = '${runId}' and (state <> 'loaded' or (kind = 'student') <> (annual_student_record_id is not null))) then
    raise exception 'development fixture: refreshed accounts are not linked to the new records';
  end if;
  if pg_temp.academy_rows('${other}') <> b.other_rows then raise exception 'development fixture: refresh touched another academy'; end if;
  if (select (recipe_version, scenario_hash, identity_recipe, state, lock_token) from edra_private.dev_runs where id = '${runId}')
      is distinct from ('edra-dev-v8'::text, '${ctx.hash}'::text, 'edra-dev-v7'::text, 'ready'::text, null::uuid)
    or (select count(*) from edra_private.dev_refreshes where run_id = '${runId}') <> 1 then
    raise exception 'development fixture: the registry does not record the refresh';
  end if;
  if exists (select 1 from public.parent_messages m where m.academy_id = b.academy_id) then
    raise exception 'development fixture: refresh queued parent messages';
  end if;
  if exists (select 1 from public.content_access_grants g where g.academy_id = b.academy_id and g.kind = 'attendance' and g.issued_at <> g.starts_at)
    or exists (select 1 from public.attendance_effects e where e.academy_id = b.academy_id and e.effect_type = 'explanation_access'
      and e.processed_at is null and exists (select 1 from public.session_taught_content t where t.session_id = e.session_id)) then
    raise exception 'development fixture: attendance access was not recorded historically';
  end if;
end $$;

-- Repeating the applied refresh is refused without changes, with or without the lock.
savepoint repeated;
${dropFixtures}
${document("doc")}
${mustFail("repeated", refreshBody(ctx))}
savepoint relocked;
update edra_private.dev_runs set lock_token = '${ctx.lockToken}', lock_expires_at = now() + interval '30 minutes' where id = '${runId}';
${dropFixtures}
${document(`jsonb_set(doc, '{expectedHash}', to_jsonb('${ctx.hash}'::text))`)}
${mustFail("relocked", refreshBody({ ...ctx, expectedHash: ctx.hash }))}
`;
}
