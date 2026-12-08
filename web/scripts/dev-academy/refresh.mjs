// `refresh`: replaces the history of an existing registered synthetic academy with a newer recipe, in place.
// The academy ID, slug, run, registered Auth accounts (and so every login and stored preview credential) stay.
// The dry-run is read-only. Apply takes the run's lock, stages the load document, then runs one transaction:
// refresh.sql (checks under the row lock, purge), load.sql (mode refresh), baseline verification of the loaded
// dataset, the registry update and the refresh record. Any failure rolls everything back, so the previous dataset
// stays valid; a repeated apply after success is a no-op, and a concurrent one cannot take the lock.
import { randomUUID } from "node:crypto";

import { jsonLiteral, sqlLiteral } from "./connection.mjs";
import { clearPartsSql, missingMigrations, splitParts, stagePartSql } from "./create.mjs";
import { lockReadySql, refreshDocument, refreshSql, releaseSql } from "./refresh-sql.mjs";
import { refusals as resetRefusals, impactSql } from "./reset.mjs";
import { scenarioAccounts, scenarioHash, uuid } from "./registry.mjs";
import { buildScenario, IDENTITY_RECIPES, validateScenario } from "./scenario.mjs";
import { verificationReport } from "./verify.mjs";

export { lockReadySql, refreshBody, refreshDocument, refreshSql, releaseSql } from "./refresh-sql.mjs";

export const REFRESH_RECIPES = Object.freeze(["edra-dev-v8"]);
export const APPLY_TIMEOUT_MS = 600_000;
const one = async (runSql, sql) => (await runSql(sql)).at(-1)?.result;

/** The registered run that owns an academy slug in this project; read-only. */
export function runBySlugSql(projectRef, slug) {
  return `select coalesce(jsonb_agg(to_jsonb(r) - 'lock_token' || jsonb_build_object('academy_slug', a.slug, 'academy_name', a.name,
    'locked', r.lock_token is not null and r.lock_expires_at > now())), '[]'::jsonb) as result
  from public.academies a join edra_private.dev_runs r on r.academy_id = a.id
  where a.slug = ${sqlLiteral(slug)} and r.project_ref = ${sqlLiteral(projectRef)};`;
}

export function preflightSql() {
  return `select jsonb_build_object(
    'registry', to_regclass('edra_private.dev_runs') is not null,
    'refresh_registry', to_regclass('edra_private.dev_refreshes') is not null,
    'migrations', (select coalesce(jsonb_agg(name), '[]'::jsonb) from supabase_migrations.schema_migrations),
    'finishes', to_regclass('edra_private.content_lesson_finishes') is not null,
    'progress_reads', to_regprocedure('public.staff_student_activity(uuid,uuid)') is not null
  ) as result;`;
}

/** Registered people versus the scenario's: mismatched logins/names/states and unreserved parent contacts. */
export function identitySql(runId, accounts) {
  return `with p as (select x->>'logicalId' as logical_id, x->>'phone' as phone, x->>'displayName' as name, x->>'parentPhone' as parent
    from jsonb_array_elements(${jsonLiteral(accounts.map(({ logicalId, phone, displayName, parentPhone }) => ({ logicalId, phone, displayName, parentPhone })))}) x)
  select jsonb_build_object(
    'registered', (select count(*) from edra_private.dev_accounts a where a.run_id = '${uuid(runId)}'),
    'expected', (select count(*) from p),
    'mismatched', (select coalesce(jsonb_agg(p.logical_id order by p.logical_id), '[]'::jsonb) from p
      left join edra_private.dev_accounts a on a.run_id = '${runId}' and a.logical_id = p.logical_id
      where a.user_id is null or a.phone <> p.phone or a.display_name <> p.name or a.state not in ('created', 'loaded')),
    'parents_unreserved', (select count(*) from p where p.parent is not null and not exists (select 1 from edra_private.dev_contacts c
      where c.phone = p.parent and c.run_id = '${runId}' and c.logical_id = p.logical_id and c.purpose = 'parent' and c.released_at is null)),
    'records', (select coalesce(jsonb_object_agg(a.logical_id, a.annual_student_record_id), '{}'::jsonb) from edra_private.dev_accounts a
      where a.run_id = '${runId}' and a.kind = 'student' and a.annual_student_record_id is not null),
    'open_year', (select y.start_year from public.academic_years y join edra_private.dev_runs r on r.academy_id = y.academy_id
      where r.id = '${runId}' and y.closed_at is null),
    'years', (select count(*) from public.academic_years y join edra_private.dev_runs r on r.academy_id = y.academy_id where r.id = '${runId}')
  ) as result;`;
}

/** The scenario a refresh of this run loads: v8 on the run's own seed, keeping the people of its identity basis. */
export function refreshScenario(run, { recipe = REFRESH_RECIPES[0], referenceDate }) {
  if (!REFRESH_RECIPES.includes(recipe)) throw new Error(`Refresh supports ${REFRESH_RECIPES.join(", ")} only.`);
  const identity = run.identity_recipe ?? run.recipe_version;
  if (!IDENTITY_RECIPES.includes(identity)) {
    throw new Error(`Run recipe ${identity} has ${run.student_count} students; refresh keeps people only from ${IDENTITY_RECIPES.join(", ")}.`);
  }
  // The registered head-count covers runs created with an explicit --students.
  const scenario = buildScenario({ recipeVersion: recipe, seed: run.seed, referenceDate, identity, students: run.student_count });
  const validation = validateScenario(scenario);
  if (!validation.valid) throw new Error(`scenario is invalid (${validation.errors.length} errors): ${validation.errors.slice(0, 3).join("; ")}`);
  return scenario;
}

/** Read-only preflight. Returns {run, scenario, hash, current, refusals, notes}; never writes. */
export async function planRefresh({ runSql, projectRef, slug, recipe, referenceDate, migrationFiles }) {
  const refusals = [];
  const preflight = await one(runSql, preflightSql());
  if (!preflight?.registry || !preflight.refresh_registry) {
    return { refusals: ["development refresh migrations are not applied to this project"] };
  }
  const missing = missingMigrations(preflight.migrations, migrationFiles);
  if (missing.length) refusals.push(`project is missing repository migrations: ${missing.join(", ")}`);
  const runs = await one(runSql, runBySlugSql(projectRef, slug));
  if (runs.length !== 1) return { refusals: [...refusals, runs.length ? "several registered runs own this slug" : `no registered synthetic academy has slug ${slug} in this project`] };
  const run = runs[0];
  // The reset dry-run's ownership, isolation and preview refusals apply unchanged; only a ready run is refreshed.
  const impact = (await runSql(impactSql(run.id)))[0]?.result ?? {};
  refusals.push(...resetRefusals(impact, projectRef).filter((r) => !r.startsWith("run state")));
  if (run.state !== "ready") refusals.push(`run state ${run.state} is not ready`);
  if (run.locked) refusals.push("another create or refresh holds the run lock");

  let scenario = null;
  try {
    scenario = refreshScenario(run, { recipe, referenceDate });
  } catch (error) {
    return { run, refusals: [...refusals, error.message], preflight };
  }
  const hash = scenarioHash(scenario);
  const identity = await one(runSql, identitySql(run.id, scenarioAccounts(scenario, run.id)));
  if (identity.mismatched.length || identity.registered !== identity.expected) {
    refusals.push(`registered accounts differ from the scenario people (${identity.registered} registered, ${identity.expected} expected, mismatched ${identity.mismatched.slice(0, 5).join(", ") || "none"})`);
  }
  if (identity.parents_unreserved) refusals.push(`${identity.parents_unreserved} parent contact(s) are not reserved for this run`);
  const startYear = Number(scenario.config.academicYear.startsOn.slice(0, 4));
  if (identity.years !== 1 || identity.open_year !== startYear) refusals.push(`the academy year (${identity.open_year ?? "none"}) differs from the scenario year ${startYear}`);
  const current = run.scenario_hash === hash;
  return { run, scenario, hash, current, refusals, preflight, impact, records: identity.records };
}

/** Students whose annual record ID changed between two {logicalId: recordId} maps (continuity of student URLs). */
export function recordChanges(before, after) {
  return Object.entries(before).filter(([key, id]) => after[key] !== id).map(([key]) => key);
}

export const studentRecordsSql = (runId) => `select coalesce(jsonb_object_agg(a.logical_id, a.annual_student_record_id), '{}'::jsonb) as result
  from edra_private.dev_accounts a where a.run_id = '${uuid(runId)}' and a.kind = 'student' and a.annual_student_record_id is not null;`;

const runRowSql = (runId) => `select to_jsonb(r) - 'lock_token' as result from edra_private.dev_runs r where r.id = '${uuid(runId)}';`;

/**
 * Applies a planned refresh. Returns {status: 'current'|'refreshed', run}. Throws on refusal or failure; after a
 * failure the previous dataset stays (the transaction rolled back) and the lock and staged pieces are released.
 */
export async function applyRefresh({ runSql, plan, expectHash, projectRef, partChars, log = console.log, lockToken = randomUUID(), refreshId = randomUUID() }) {
  if (plan.refusals.length) throw new Error(`refused: ${plan.refusals.join("; ")}`);
  if (plan.current) return { status: "current", run: plan.run };
  if (expectHash !== plan.run.scenario_hash) throw new Error("--expect-hash differs from the registered scenario hash; repeat the dry-run.");
  const ctx = {
    runId: plan.run.id, lockToken, refreshId, hash: plan.hash, scenario: plan.scenario, expectedHash: expectHash, projectRef,
    academySlug: plan.run.academy_slug,
  };
  if (!(await one(runSql, lockReadySql(ctx.runId, lockToken, expectHash)))) {
    throw new Error("The run could not be locked: it changed, is being created or refreshed, or a preview became active.");
  }
  try {
    const cleared = await one(runSql, clearPartsSql(ctx));
    if (!cleared?.locked) throw new Error("Run lock was lost before staging.");
    const parts = splitParts(refreshDocument(ctx), partChars);
    for (const [seq, part] of parts.entries()) {
      if (!(await one(runSql, stagePartSql(ctx, seq, part)))) throw new Error(`Run lock was lost while staging part ${seq}.`);
    }
    log(`Staged ${parts.length} piece(s); applying the refresh transaction.`);
    await runSql(refreshSql(ctx, parts.length), { timeoutMs: APPLY_TIMEOUT_MS });
  } catch (error) {
    // A lost response can hide a committed refresh: the registry decides.
    const after = await one(runSql, runRowSql(ctx.runId)).catch(() => null);
    if (after?.scenario_hash === plan.hash) return { status: "refreshed", run: after };
    await runSql(releaseSql(ctx.runId, lockToken)).catch(() => {});
    if (after === null) throw new Error(`${error.message} (outcome unknown: inspect the run before retrying)`);
    throw new Error(`${error.message}; the previous dataset is unchanged`);
  }
  const after = await one(runSql, runRowSql(ctx.runId));
  if (after?.scenario_hash !== plan.hash) throw new Error("The refresh transaction finished without registering the new scenario.");
  return { status: "refreshed", run: after };
}

/** Counts of the currently loaded dataset, for the dry-run's before/after table; read-only. */
export async function currentCounts(runSql, runId) {
  return (await verificationReport(runSql, runId))?.counts ?? null;
}
