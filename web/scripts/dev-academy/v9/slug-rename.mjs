// Read-only preflight assessment for renaming a registered synthetic academy slug (e.g. edra-dev-aa0f29a1 -> code4beginners).
//
// Important repository invariant (20261130235959_migration_baseline.sql):
//   public.academies enforces BEFORE UPDATE OF slug trigger `academies_slug_immutable` -> `public.prevent_academy_slug_change()`,
//   which unconditionally raises 'Academy links cannot be changed after creation'.
// No supported CLI/RPC rename operation currently exists. This module performs read-only checks and reports exact blockers/gaps
// without ever direct-writing around the immutability trigger.

import { sqlLiteral } from "../connection.mjs";

export const RESERVED_ACADEMY_SLUGS = Object.freeze([
  "app", "learn", "auth", "onboarding", "api", "invite", "account", "profile",
  "calendar", "content", "assignments", "quizzes", "attendance", "results",
]);

const RESERVED_SET = new Set(RESERVED_ACADEMY_SLUGS);
export const ACADEMY_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Pure local validation matching `public.academies_slug_format` and `public.academy_slug_is_available`. */
export function validateAcademySlug(slug) {
  const issues = [];
  if (typeof slug !== "string" || slug.length < 1 || slug.length > 50) {
    issues.push("slug must be between 1 and 50 characters");
  } else {
    if (!ACADEMY_SLUG_PATTERN.test(slug)) {
      issues.push("slug must use lowercase letters, digits, and single hyphens only");
    }
    if (RESERVED_SET.has(slug)) {
      issues.push(`slug "${slug}" is reserved by platform routing`);
    }
  }
  return { valid: issues.length === 0, issues };
}

/** Read-only SQL checking live slug uniqueness, run registration, active controls/sessions, and immutability trigger. */
export function renameSlugPreflightSql(projectRef, fromSlug, toSlug) {
  return `select jsonb_build_object(
    'source_academy', (
      select jsonb_build_object('id', a.id, 'slug', a.slug, 'name', a.name)
      from public.academies a where a.slug = ${sqlLiteral(fromSlug)}
    ),
    'source_run', (
      select jsonb_build_object('id', r.id, 'state', r.state, 'project_ref', r.project_ref, 'recipe_version', r.recipe_version,
        'locked', r.lock_token is not null and r.lock_expires_at > now())
      from public.academies a
      join edra_private.dev_runs r on r.academy_id = a.id
      where a.slug = ${sqlLiteral(fromSlug)} and r.project_ref = ${sqlLiteral(projectRef)}
    ),
    'target_taken', exists (select 1 from public.academies a where a.slug = ${sqlLiteral(toSlug)}),
    'active_preview_controls', (
      select count(*)::integer from edra_private.dev_controls c
      join edra_private.dev_runs r on r.id = c.run_id
      join public.academies a on a.id = r.academy_id
      where a.slug = ${sqlLiteral(fromSlug)} and c.ended_at is null and c.expires_at > now()
    ),
    'active_agent_sessions', (
      select count(*)::integer from edra_private.dev_agent_sessions s
      join edra_private.dev_runs r on r.id = s.run_id
      join public.academies a on a.id = r.academy_id
      where a.slug = ${sqlLiteral(fromSlug)} and s.ended_at is null and s.expires_at > now()
    ),
    'immutability_trigger_present', exists (
      select 1 from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'academies'
        and t.tgname = 'academies_slug_immutable' and not t.tgisinternal
    ),
    'supported_rename_rpc_present', (
      to_regprocedure('edra_private.dev_rename_academy_slug(uuid,text,text)') is not null
    )
  ) as result;`;
}

/**
 * Assesses renaming `fromSlug` -> `toSlug`. Always read-only.
 * When `runSql` is omitted, runs pure local constraint & gap assessment without network access.
 */
export async function assessAcademySlugRename({ fromSlug, toSlug, projectRef = null, runSql = null }) {
  const fromCheck = validateAcademySlug(fromSlug);
  const toCheck = validateAcademySlug(toSlug);
  const blockers = [];
  const notes = [];

  if (!fromCheck.valid) blockers.push(`source slug invalid: ${fromCheck.issues.join("; ")}`);
  if (!toCheck.valid) blockers.push(`target slug invalid: ${toCheck.issues.join("; ")}`);
  if (fromSlug === toSlug) blockers.push("source and target slugs are identical");

  let live = null;
  if (runSql && projectRef) {
    live = (await runSql(renameSlugPreflightSql(projectRef, fromSlug, toSlug)))[0]?.result ?? null;
    if (!live?.source_academy) blockers.push(`source academy "${fromSlug}" was not found`);
    if (!live?.source_run) blockers.push(`"${fromSlug}" is not a registered synthetic run of project ${projectRef}`);
    else {
      if (live.source_run.state !== "ready") blockers.push(`registered run is in state "${live.source_run.state}", expected "ready"`);
      if (live.source_run.locked) blockers.push("registered run currently holds a lock");
    }
    if (live?.target_taken) blockers.push(`target slug "${toSlug}" is already taken in public.academies`);
    if ((live?.active_preview_controls ?? 0) > 0) blockers.push(`${live.active_preview_controls} active Developer mode preview control(s) exist`);
    if ((live?.active_agent_sessions ?? 0) > 0) blockers.push(`${live.active_agent_sessions} active local agent session(s) exist`);
    if (live?.immutability_trigger_present && !live?.supported_rename_rpc_present) {
      blockers.push("database trigger public.academies_slug_immutable (prevent_academy_slug_change) blocks UPDATE on public.academies.slug and no scoped dev_rename_academy_slug RPC migration is installed");
    }
  } else {
    blockers.push("no supported CLI/RPC rename operation exists: public.academies enforces trigger academies_slug_immutable (prevent_academy_slug_change) and direct-writing around it is prohibited without an approved scoped migration");
  }

  notes.push(
    "edra_private.dev_runs stores academy_id (UUID), not academy_slug, and scenario_hash excludes academySlug, so academy/run IDs, student annual_student_record_id URLs (by record UUID), and baseline hashes remain intact once renamed via an authorized migration.",
    "Active dev_controls.return_path, dev_agent_sessions.destination, and local ~/.config/edra/dev-data-cli.json cached default academy slug must be clear or refreshed (`npm run dev:data -- use <new-slug>`) when a rename occurs.",
  );

  return {
    fromSlug,
    toSlug,
    formatValid: fromCheck.valid && toCheck.valid,
    reserved: RESERVED_SET.has(toSlug),
    supportedOperationExists: Boolean(live?.supported_rename_rpc_present),
    safeToDirectWrite: false,
    canExecute: blockers.length === 0 && Boolean(live?.supported_rename_rpc_present),
    blockers,
    notes,
    live,
  };
}
