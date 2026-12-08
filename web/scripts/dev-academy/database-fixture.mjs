// Emit a rollback-only integration fixture for db-ci.sh's disposable GitHub runner database.
// This script does not connect anywhere and needs no credentials or npm dependencies.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildScenario } from "./scenario.mjs";
import { jsonLiteral, sqlLiteral } from "./connection.mjs";
import { scenarioAccounts, scenarioHash } from "./registry.mjs";
import { expectedCounts, OPTIONAL_COUNTS } from "./verify.mjs";
import { loadScript } from "./load-script.mjs";
import { lockReadySql, refreshBody, refreshDocument } from "./refresh-sql.mjs";
import { sqlFile } from "./load-script.mjs";
import { exampleProblems, projectionsQuery } from "./examples.mjs";

if (process.env.GITHUB_ACTIONS !== "true" || process.env.RUNNER_ENVIRONMENT !== "github-hosted") {
  throw new Error("Development academy database fixture is restricted to the disposable GitHub Actions database job.");
}
// "refresh" loads edra-dev-v7, then refreshes that academy in place to edra-dev-v8 keeping its people.
// "examples RECIPE installed|absent" reads a fixture's psql output on stdin and checks its EXAMPLES line: the
// named students against the real staff Progress/Online activity reads, or that those reads are absent.
const recipe = process.argv[2];
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Cairo" }).format(new Date());
const year = Number(today.slice(0, 4)) - (today.slice(5) < "08-16" ? 1 : 0);
const runId = "d0e50000-0000-4000-8000-000000000001";
const refreshTarget = () => buildScenario({ recipeVersion: "edra-dev-v8", referenceDate: `${year}-11-27`, identity: "edra-dev-v7" });
if (recipe === "examples") process.exit(checkExamples(process.argv[3], process.argv[4]));
if (!["edra-dev-v3", "edra-dev-v4", "edra-dev-v5", "edra-dev-v6", "edra-dev-v7", "edra-dev-v8", "refresh"].includes(recipe)) throw new Error("Specify a supported fixture recipe.");
const refresh = recipe === "refresh";
const scenario = buildScenario({ recipeVersion: refresh ? "edra-dev-v7" : recipe, referenceDate: `${year}-11-27` });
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
${recipe === "edra-dev-v8" ? examplesSql(scenario) : ""}
${refresh ? refreshScript() : ""}
rollback;
`);

// Prints one "EXAMPLES <rows json>" line from the real reads where installed, else "EXAMPLES absent".
function examplesSql(target) {
  const [claims, read] = projectionsQuery(runId, target.examples.map((e) => e.accountKey)).split(/\n(?=select coalesce)/);
  return `select to_regprocedure('public.staff_student_activity(uuid,uuid)') is not null
  and to_regprocedure('public.staff_student_progress(uuid,uuid,integer,text)') is not null as examples_installed \\gset
\\if :examples_installed
${claims}
${read.replace("select coalesce(", "select 'EXAMPLES ' || coalesce(").replace(/ as result\n/, "::text as line\n")}
select set_config('request.jwt.claims', '', true);
\\else
select 'EXAMPLES absent';
\\endif`;
}

function checkExamples(label, expected) {
  const target = label === "refresh" ? refreshTarget() : buildScenario({ recipeVersion: label, referenceDate: `${year}-11-27` });
  const lines = readFileSync(0, "utf8").split("\n").filter((line) => line.startsWith("EXAMPLES "));
  const found = lines.length !== 1 ? `${lines.length} EXAMPLES lines` : lines[0] === "EXAMPLES absent" ? "absent" : "installed";
  if (found !== expected) { console.error(`examples ${label}: expected ${expected}, found ${found}`); return 1; }
  if (found === "absent") { console.log(`examples ${label}: staff progress reads absent (checked)`); return 0; }
  const problems = exampleProblems(target, runId, JSON.parse(lines[0].slice("EXAMPLES ".length)));
  for (const problem of problems) console.error(`examples ${label}: ${problem}`);
  if (!problems.length) console.log(`examples ${label}: ${target.examples.length} named students match the staff reads`);
  return problems.length ? 1 : 0;
}

// The v7 run becomes ready, then is refreshed in place to v8. Each step runs the CLI's exact transaction body.
function refreshScript() {
  const target = refreshTarget();
  const base = { runId, refreshId: "d0e50000-0000-4000-8000-000000000010", expectedHash: scenarioHash(scenario), projectRef: "abcdefghijklmnopqrst", academySlug: "edra-fixture" };
  const youtube = "d0e50000-0000-4000-8000-000000000034";
  const ctx = { ...base, lockToken: "d0e50000-0000-4000-8000-000000000011", scenario: target, hash: scenarioHash(target), discardExternal: [youtube] };
  const other = "d0e50000-0000-4000-8000-000000000020";
  // A real (non-generated) account that linked itself as a student of the academy, with one annual record.
  const linked = { user: "d0e50000-0000-4000-8000-000000000040", profile: "d0e50000-0000-4000-8000-000000000041", record: "d0e50000-0000-4000-8000-000000000042" };
  const linkedSql = `insert into public.academy_student_profiles (id, academy_id, created_by, user_id, linked_at)
values ('${linked.profile}', (select academy_id from refresh_before), '${linked.user}', '${linked.user}', now());
insert into public.annual_student_records (id, academy_id, academic_year_id, academy_student_profile_id, full_name, student_phone,
  parent_phone, level_id, track_id, primary_group_id, participation_type, created_by)
select '${linked.record}', x.academy_id, x.academic_year_id, '${linked.profile}', 'Fixture Real Student', '+201599999990',
  x.parent_phone, x.level_id, x.track_id, x.primary_group_id, x.participation_type, '${linked.user}'
from public.annual_student_records x where x.academy_id = (select academy_id from refresh_before) order by x.id limit 1;`;
  const withLink = `jsonb_set(doc, '{discardStudentLinks}', '["${linked.user}"]')`;
  const dropFixtures = `do $$ declare t text; begin
  for t in select c.relname from pg_class c where c.relnamespace = pg_my_temp_schema() and c.relkind = 'r'
    and (c.relname like 'fx%' or c.relname in ('refresh_report')) loop execute format('drop table pg_temp.%I', t); end loop;
end $$;`;
  // The document is embedded once; each step copies it, the faulty one with a session starter that is not a
  // generated staff account (the load fails after the purge), the repeated one expecting the new hash.
  const bank = { label: "d0e50000-0000-4000-8000-000000000030", question: "d0e50000-0000-4000-8000-000000000031",
    collection: "d0e50000-0000-4000-8000-000000000032", media: "d0e50000-0000-4000-8000-000000000033" };
  // Adds rows the purge would destroy, then runs refresh.sql (the in-transaction checks and purge) expecting the
  // refusal: every academy row, the added ones included, is unchanged afterwards.
  const guarded = (label, setup, message, doc = "doc") => `savepoint ${label}_setup;
${setup}
create temp table guard_before on commit drop as select pg_temp.academy_rows((select academy_id from refresh_before)) as rows;
${dropFixtures}
${document(doc)}
savepoint ${label};
${mustFail(label, sqlFile("refresh.sql"), message)}
do $$ begin
  if pg_temp.academy_rows((select academy_id from refresh_before)) <> (select rows from guard_before) then
    raise exception 'development fixture: a refused refresh (${label}) changed academy rows';
  end if;
end $$;
rollback to savepoint ${label}_setup;`;
  const youtubeSql = `insert into public.content_assets (id, academy_id, lesson_id, created_by, kind, name, mime_type, status, youtube_id, duration_seconds)
select '${youtube}', l.academy_id, l.id, '${developerId}', 'video', 'Fixture YouTube', 'video/youtube', 'ready', 'aaaaaaaaaaa', 120
from public.content_lessons l where l.academy_id = (select academy_id from refresh_before) order by l.id limit 1;`;
  const document = (expr) => `create temp table fx on commit drop as select ${expr} as doc from refresh_document;`;
  // With `message`, the body must be one statement (LAST_ERROR_MESSAGE is the last statement's) failing with it.
  const mustFail = (label, body, message) => `\\set ON_ERROR_STOP 0
${body}
\\set ON_ERROR_STOP 1
\\if :ERROR
rollback to savepoint ${label};
${message ? `select position(${sqlLiteral(message)} in :'LAST_ERROR_MESSAGE') > 0 as expected_error \\gset
\\if :expected_error
\\else
do $$ begin raise exception 'development fixture: % failed with another error', '${label}'; end $$;
\\endif` : ""}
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
-- An unrelated academy that the refresh must not touch, and a real account that is not part of the run.
insert into auth.users (id, phone, raw_user_meta_data) values ('${linked.user}', '201599999990', '{"full_name":"Fixture Real Student"}');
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
${document(`jsonb_set(doc - 'discardExternal', '{scenario,sessions,0,startedById}', '"missing-staff"')`)}
${mustFail("faulty", refreshBody(ctx))}
do $$ begin
  if pg_temp.academy_rows((select academy_id from refresh_before)) <> (select academy_rows from refresh_before)
    or (select scenario_hash from edra_private.dev_runs where id = '${runId}') <> '${ctx.expectedHash}' then
    raise exception 'development fixture: a failed refresh changed the previous dataset';
  end if;
end $$;

-- Bank work and uploaded media refuse the refresh under the run lock: nothing is deleted or detached.
${guarded("bank", `insert into public.labels (id, academy_id, name, color, domain)
  values ('${bank.label}', (select academy_id from refresh_before), 'Fixture bank label', 'blue', 'questions');
insert into public.question_bank_questions (academy_id, id, program_id, lesson_id, created_by, payload)
select p.academy_id, '${bank.question}', p.id, l.id, '${developerId}',
  '{"prompt": "Fixture question", "choices": [], "visuals": [], "source": {}}'
from public.content_programs p join public.content_lessons l on l.program_id = p.id
where p.academy_id = (select academy_id from refresh_before) order by p.id, l.id limit 1;
insert into public.question_bank_collections (academy_id, id, kind, name, created_by)
values ((select academy_id from refresh_before), '${bank.collection}', 'topic', 'Fixture topic', '${developerId}');
insert into public.question_bank_memberships (academy_id, collection_id, question_id, created_by)
values ((select academy_id from refresh_before), '${bank.collection}', '${bank.question}', '${developerId}');
insert into public.question_bank_question_labels (academy_id, question_id, label_id)
values ((select academy_id from refresh_before), '${bank.question}', '${bank.label}');`, "the question bank of this academy is not empty")}
${guarded("collection", `insert into public.question_bank_collections (academy_id, id, kind, name, created_by)
values ((select academy_id from refresh_before), '${bank.collection}', 'custom', 'Fixture collection', '${developerId}');`, "the question bank of this academy is not empty")}
${guarded("media", `insert into public.content_assets (id, academy_id, lesson_id, created_by, kind, name, mime_type, status, provider_upload_id)
select '${bank.media}', l.academy_id, l.id, '${developerId}', 'video', 'Fixture upload', 'video/mp4', 'processing', 'fixture-upload'
from public.content_lessons l where l.academy_id = (select academy_id from refresh_before) order by l.id limit 1;`, "uploaded or provider-managed media exists")}
${guarded("youtube", youtubeSql, "external YouTube references differ", `doc - 'discardExternal'`)}
${guarded("stale", "", "external YouTube references differ")}
${guarded("linked", linkedSql, "real accounts linked as students differ")}
${guarded("stale_link", "", "real accounts linked as students differ", withLink)}

-- The refresh: same academy, slug and accounts; the v8 history verified inside the transaction. The developer
-- was made an Admin and stays one; the external YouTube reference and the real student link named for discard go
-- with the history, while that account's Auth user and global profile stay.
${youtubeSql}
${linkedSql}
update public.academy_memberships set role = 'admin' where user_id = '${developerId}' and academy_id = (select academy_id from refresh_before);
${dropFixtures}
${document(withLink)}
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
  if exists (select 1 from public.content_assets where id = '${youtube}') then raise exception 'development fixture: the named YouTube reference stayed'; end if;
  if exists (select 1 from public.academy_student_profiles where id = '${linked.profile}' or user_id = '${linked.user}')
    or exists (select 1 from public.annual_student_records where id = '${linked.record}') then
    raise exception 'development fixture: the named real student link stayed';
  end if;
  if not exists (select 1 from auth.users where id = '${linked.user}') or not exists (select 1 from public.profiles where id = '${linked.user}') then
    raise exception 'development fixture: refresh removed a real account';
  end if;
  if pg_temp.academy_rows('${other}') <> b.other_rows then raise exception 'development fixture: refresh touched another academy'; end if;
  if (select role from public.academy_memberships where academy_id = b.academy_id and user_id = '${developerId}') is distinct from 'admin' then
    raise exception 'development fixture: refresh changed the developer membership role';
  end if;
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

${examplesSql(target)}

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
