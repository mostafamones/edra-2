// `refresh`: replaces the history of an existing registered synthetic academy with a newer recipe, in place.
// The academy ID, slug, run, registered Auth accounts (and so every login and stored preview credential) stay.
// The dry-run is read-only. Apply takes the run's lock, stages the load document, then runs one transaction:
// refresh.sql (checks under the row lock, purge), load.sql (mode refresh), baseline verification of the loaded
// dataset, the registry update and the refresh record. Any failure rolls everything back, so the previous dataset
// stays valid; a repeated apply after success is a no-op, and a concurrent one cannot take the lock.
import { randomUUID } from "node:crypto";

import { jsonLiteral, sqlLiteral } from "./connection.mjs";
import { clearPartsSql, missingMigrations, splitParts, stagePartSql } from "./create.mjs";
import { confirmSql, lockReadySql, refreshDocument, refreshSql, releaseSql } from "./refresh-sql.mjs";
import { refusals as resetRefusals, impactSql } from "./reset.mjs";
import { scenarioAccounts, scenarioHash, uuid } from "./registry.mjs";
import { buildScenario, IDENTITY_RECIPES, validateScenario } from "./scenario.mjs";
import { verificationReport } from "./verify.mjs";
import { resolveV9Horizon } from "./v9/compiler.mjs";
import { V9_RECIPE_VERSION } from "./v9/schema.mjs";

export { confirmSql, lockReadySql, refreshBody, refreshDocument, refreshSql, releaseSql } from "./refresh-sql.mjs";

export const REFRESH_RECIPES = Object.freeze(["edra-dev-v8", V9_RECIPE_VERSION]);
export const APPLY_TIMEOUT_MS = 600_000;
const one = async (runSql, sql, options) => (await runSql(sql, options)).at(-1)?.result;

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

/**
 * Work a refresh would destroy or detach that the loader cannot recreate (refused, also under the row lock in
 * refresh.sql), the developer's membership (kept) and what is lost with the history (disclosed). Read-only.
 */
export function guardSql(runId) {
  const id = uuid(runId);
  const n = (table, extra = "") => `(select count(*) from public.${table} x, r where x.academy_id = r.academy_id${extra})`;
  return `with r as (select academy_id, developer_id from edra_private.dev_runs where id = '${id}')
  select jsonb_build_object(
    'bank_questions', ${n("question_bank_questions")},
    'bank_collections', ${n("question_bank_collections")},
    'bank_memberships', ${n("question_bank_memberships")},
    'bank_labels', ${n("question_bank_question_labels")},
    'owned_media', ${n("content_assets", " and not x.placeholder and x.youtube_id is null")},
    'external_media', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'youtube_id', x.youtube_id, 'lesson', l.draft->>'title')
      order by x.id), '[]'::jsonb) from public.content_assets x join r on x.academy_id = r.academy_id
      left join public.content_lessons l on l.id = x.lesson_id where x.youtube_id is not null),
    'developer_role', (select m.role::text from public.academy_memberships m, r where m.academy_id = r.academy_id and m.user_id = r.developer_id),
    'developer_suspended', (select m.suspended_at is not null from public.academy_memberships m, r where m.academy_id = r.academy_id and m.user_id = r.developer_id),
    'previews', (select count(*) from edra_private.dev_controls c where c.run_id = '${id}'),
    'records', ${n("annual_student_records")},
    'unregistered_records', ${n("annual_student_records", ` and x.id not in (select a.annual_student_record_id from edra_private.dev_accounts a
      where a.run_id = '${id}' and a.annual_student_record_id is not null)`)},
    'foreign_students', (select coalesce(jsonb_agg(jsonb_build_object('user_id', p.user_id, 'profile_id', p.id, 'name', f.full_name,
      'records', (select count(*) from public.annual_student_records x where x.academy_student_profile_id = p.id),
      'generated', exists (select 1 from edra_private.dev_accounts a where a.user_id = p.user_id) or p.user_id = r.developer_id)
      order by p.user_id), '[]'::jsonb) from public.academy_student_profiles p join r on p.academy_id = r.academy_id
      left join public.profiles f on f.id = p.user_id
      where p.user_id is not null and p.user_id not in (select a.user_id from edra_private.dev_accounts a
        where a.run_id = '${id}' and a.kind = 'student' and a.user_id is not null)),
    'shared_accounts', (select count(*) from edra_private.dev_accounts a where a.run_id = '${id}' and a.source_run_id is not null),
    'outside_unregistered_student_profiles', (select count(*) from public.academy_student_profiles p
      join edra_private.dev_accounts a on a.run_id = '${id}' and a.user_id = p.user_id
      join edra_private.dev_runs cur on cur.id = '${id}'
      where p.academy_id <> cur.academy_id and not (
        a.kind = 'student' and exists (
          select 1 from edra_private.dev_accounts o join edra_private.dev_runs orun on orun.id = o.run_id
          where o.user_id = a.user_id and o.kind = 'student' and o.state = 'loaded'
            and orun.academy_id = p.academy_id and orun.state = 'ready'
            and orun.developer_id = cur.developer_id and orun.project_ref = cur.project_ref
            and coalesce(o.source_run_id, o.run_id) = coalesce(a.source_run_id, a.run_id)
        )
      ))
  ) as result;`;
}

/**
 * Refusals of a guardSql report. Uploaded or provider-managed media always refuses. An external YouTube reference
 * (only a link; nothing is stored or provisioned) refuses unless `discard` names exactly the references present.
 * A real account linked as a student refuses unless `discardLinks` names exactly the linked user IDs: its academy
 * profile and records go with the history; its Auth user, global profile and other academies are untouched.
 */
export function guardRefusals(guard, discard = [], discardLinks = []) {
  const refusals = [];
  const bank = ["bank_questions", "bank_collections", "bank_memberships", "bank_labels"].filter((k) => guard[k] > 0);
  if (bank.length) refusals.push(`the question bank is not empty (${bank.map((k) => `${k.slice(5)} ${guard[k]}`).join(", ")}); a refresh would delete it`);
  if (guard.owned_media > 0) refusals.push(`${guard.owned_media} uploaded or provider-managed media asset(s) would be deleted`);
  const external = guard.external_media.map((x) => x.id);
  const unnamed = external.filter((id) => !discard.includes(id));
  const stale = discard.filter((id) => !external.includes(id));
  if (unnamed.length) refusals.push(`external YouTube reference(s) ${unnamed.join(", ")} would be removed; with the owner's permission, name them with --discard-external ${external.join(",")}`);
  if (stale.length) refusals.push(`--discard-external names ${stale.join(", ")}, which is not an external YouTube reference of this academy`);
  const linked = (guard.foreign_students ?? []).map((x) => x.user_id);
  const unnamedLinks = linked.filter((id) => !discardLinks.includes(id));
  const staleLinks = discardLinks.filter((id) => !linked.includes(id));
  const generated = (guard.foreign_students ?? []).filter((x) => x.generated).map((x) => x.user_id);
  if (unnamedLinks.length) refusals.push(`real account(s) ${unnamedLinks.join(", ")} are linked as students in this academy; with the owner's permission to drop that link and its records, name them with --discard-student-link ${linked.join(",")}`);
  if (staleLinks.length) refusals.push(`--discard-student-link names ${staleLinks.join(", ")}, which is not a real account linked as a student of this academy`);
  if (generated.length) refusals.push(`linked student(s) ${generated.join(", ")} are the developer or a generated account; a refresh does not detach them`);
  if ((guard.shared_accounts ?? 0) > 0) refusals.push(`${guard.shared_accounts} shared synthetic student account(s) are linked to this academy; a refresh would detach them`);
  if ((guard.outside_unregistered_student_profiles ?? 0) > 0) refusals.push("generated students participate in other academies");
  if (guard.developer_role === "owner") refusals.push("the developer owns this academy; the refresh restores the generated Owner");
  return refusals;
}

/** The scenario a refresh of this run loads: v8 or v9 on the run's own seed, keeping the people of its identity basis. */
export function refreshScenario(run, { recipe = REFRESH_RECIPES[0], referenceDate = null, now = new Date() } = {}) {
  if (!REFRESH_RECIPES.includes(recipe)) throw new Error(`Refresh supports ${REFRESH_RECIPES.join(", ")} only.`);
  const identity = run.identity_recipe ?? run.recipe_version;
  if (!IDENTITY_RECIPES.includes(identity)) {
    throw new Error(`Run recipe ${identity} has ${run.student_count} students; refresh keeps people only from ${IDENTITY_RECIPES.join(", ")}.`);
  }
  const effectiveDate = referenceDate ?? (recipe === V9_RECIPE_VERSION ? resolveV9Horizon({ now }).referenceDate : null);
  // The registered head-count covers runs created with an explicit --students.
  const scenario = buildScenario({ recipeVersion: recipe, seed: run.seed, referenceDate: effectiveDate, identity, students: run.student_count, now });
  const validation = validateScenario(scenario);
  if (!validation.valid) throw new Error(`scenario is invalid (${validation.errors.length} errors): ${validation.errors.slice(0, 3).join("; ")}`);
  return scenario;
}

/** Read-only preflight. Returns {run, scenario, hash, current, refusals, notes}; never writes. */
export async function planRefresh({ runSql, projectRef, slug, recipe, referenceDate, now = new Date(), migrationFiles, consolidatedMigrations, discardExternal = [], discardStudentLinks = [] }) {
  const refusals = [];
  const preflight = await one(runSql, preflightSql());
  if (!preflight?.registry || !preflight.refresh_registry) {
    return { refusals: ["development refresh migrations are not applied to this project"] };
  }
  const missing = missingMigrations(preflight.migrations, migrationFiles, consolidatedMigrations);
  if (missing.length) refusals.push(`project is missing repository migrations: ${missing.join(", ")}`);
  const runs = await one(runSql, runBySlugSql(projectRef, slug));
  if (runs.length !== 1) return { refusals: [...refusals, runs.length ? "several registered runs own this slug" : `no registered synthetic academy has slug ${slug} in this project`] };
  const run = runs[0];
  // The reset dry-run's ownership, isolation and preview refusals apply unchanged; only a ready run is refreshed.
  const impact = (await runSql(impactSql(run.id)))[0]?.result ?? {};
  const guard = await one(runSql, guardSql(run.id));
  // Real student links are judged per account by guardRefusals (they may be named for discard). Refresh keeps Auth
  // users intact, so primary runs whose students are legitimately shared with another ready run of the same developer
  // are allowed; unregistered outside profiles and secondary runs with shared accounts are refused by guardRefusals.
  const skipOutside = guard.outside_unregistered_student_profiles === 0;
  refusals.push(...resetRefusals(impact, projectRef).filter((r) => !r.startsWith("run state") && !r.startsWith("real accounts are linked")
    && !r.startsWith("other synthetic academies share") && !(skipOutside && r === "generated students participate in other academies")));
  if (run.state !== "ready") refusals.push(`run state ${run.state} is not ready`);
  if (run.locked) refusals.push("another create or refresh holds the run lock");
  refusals.push(...guardRefusals(guard, discardExternal, discardStudentLinks));

  let scenario = null;
  try {
    scenario = refreshScenario(run, { recipe, referenceDate, now });
  } catch (error) {
    return { run, refusals: [...refusals, error.message], preflight, guard };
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
  return { run, scenario, hash, current, refusals, preflight, impact, guard, discardExternal, discardStudentLinks, records: identity.records };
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
    academySlug: plan.run.academy_slug, conversion: plan.conversion, discardExternal: plan.discardExternal ?? [], discardStudentLinks: plan.discardStudentLinks ?? [],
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
    // An error or a lost response (HTTP timeout, gateway error) does not show whether the transaction committed.
    // The registry decides, read under the run row lock so a transaction still running on the server ends first
    // (it commits before its server deadline or not at all).
    const after = await one(runSql, confirmSql(ctx.runId), { timeoutMs: APPLY_TIMEOUT_MS }).catch(() => null);
    if (after?.scenario_hash === plan.hash) return { status: "refreshed", run: after };
    if (after === null) {
      // Keep the lock (it expires after 30 minutes) so nothing retries while the outcome is unknown.
      throw new Error(`${error.message} (outcome unknown until confirmed: repeat the dry-run; it prints "nothing to do" if the refresh committed, or a held lock until it expires)`);
    }
    await runSql(releaseSql(ctx.runId, lockToken)).catch(() => {});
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
