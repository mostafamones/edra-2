// Secure local-only synthetic student credential reissue, protected file export, revocation, and direct handoff.
//
// Security boundaries:
//   - Local-only: refuses CI, GitHub Actions, and production environments.
//   - Registered synthetic student accounts ONLY (`kind = 'student'`, `state = 'loaded'`, ready run in allow-listed dev project).
//     Never touches real users, real students, developer accounts, or staff accounts.
//   - Existing sealed passwords are never printed or reconstructed for normal output. Reissue rotates to fresh CSPRNG
//     passwords via Supabase Auth Admin API and re-seals `edra_private.dev_accounts.credential_ciphertext` bound to the
//     owning run's AAD (`coalesce(source_run_id, run_id)`), keeping Developer Mode, `dev:agent`, and shared multi-academy
//     identities (such as Karim) working seamlessly.
//   - Plaintext credentials are written ONLY to a mode-0600 file OUTSIDE the repository checkout (`~/.config/edra/student-credentials/`)
//     with short-lived TTL metadata. Stdout, stderr, error messages, and telemetry are strictly redacted.

import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";

import { sqlLiteral } from "../connection.mjs";
import { encryptSecret, randomPassword } from "../credentials.mjs";
import { uuid } from "../registry.mjs";

export const CREDENTIAL_BUNDLE_SCHEMA = "edra-dev-student-credentials";
export const CREDENTIAL_BUNDLE_SCHEMA_VERSION = 1;
export const DEFAULT_TTL_MINUTES = 60;
export const MIN_TTL_MINUTES = 5;
export const MAX_TTL_MINUTES = 240;
export const DEFAULT_STUDENT_ORIGIN = "http://learn.edra.localhost:3000";

const LOCAL_STUDENT_ORIGIN_PATTERN = /^http:\/\/learn\.edra\.localhost:300[0-4]$/;

export function assertLocalOnly(env = process.env) {
  if (env.CI === "true" || env.CI === "1" || env.GITHUB_ACTIONS === "true" || env.RUNNER_ENVIRONMENT === "github-hosted") {
    throw new Error("Synthetic student credential export/reissue is local-only and refused in CI.");
  }
  if (env.NODE_ENV === "production" || env.VERCEL === "1" || env.CF_PAGES === "1") {
    throw new Error("Synthetic student credential export/reissue is refused in production environments.");
  }
}

export function checkStudentOrigin(origin = DEFAULT_STUDENT_ORIGIN) {
  const trimmed = String(origin).replace(/\/+$/, "");
  if (!LOCAL_STUDENT_ORIGIN_PATTERN.test(trimmed)) {
    throw new Error(`--student-origin must be the local student app (e.g. ${DEFAULT_STUDENT_ORIGIN}).`);
  }
  return trimmed;
}

/** Masks an E.164 phone for safe console/log output: `+201012345678` -> `+2010******78`. */
export function maskPhone(phone) {
  if (typeof phone !== "string" || phone.length < 7) return "******";
  return `${phone.slice(0, 5)}${"*".repeat(Math.max(4, phone.length - 7))}${phone.slice(-2)}`;
}

export function credentialsDir(env = process.env) {
  return join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "edra", "student-credentials");
}

/**
 * Resolves a protected local credential file path and refuses any destination inside the Git checkout
 * (so plaintext credentials can never be staged or committed).
 */
export function resolveProtectedCredentialPath({ outFile = null, slug, env = process.env, repoRoot, now = new Date() }) {
  const dir = credentialsDir(env);
  const stamp = now.toISOString().replace(/[:.]/g, "-");
  const candidate = outFile ? resolve(outFile) : join(dir, `${slug}-${stamp}.json`);
  if (!candidate.endsWith(".json")) {
    throw new Error("Credential bundle path must end with .json.");
  }
  if (repoRoot) {
    const resolvedRoot = resolve(repoRoot);
    const rel = relative(resolvedRoot, candidate);
    if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
      throw new Error("Refused: credential file path must be outside the repository checkout (use default ~/.config/edra/student-credentials/).");
    }
  }
  if (existsSync(candidate) && statSync(candidate).isSymbolicLink?.()) {
    throw new Error("Refused: credential file path must not be a symlink.");
  }
  return candidate;
}

export function writeProtectedCredentialFile(path, bundle) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  chmodSync(dirname(path), 0o700);
  writeFileSync(path, `${JSON.stringify(bundle, null, 2)}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
}

/** Read-only query returning all loaded synthetic student accounts for a ready run, including shared multi-academy info. */
export function studentAccountsSql(projectRef, slug) {
  return `with target_run as (
    select r.id, r.project_ref, r.developer_id, r.academy_id, r.state,
      r.lock_token is not null and r.lock_expires_at > now() as locked,
      a.slug as academy_slug, a.name as academy_name
    from public.academies a
    join edra_private.dev_runs r on r.academy_id = a.id
    where a.slug = ${sqlLiteral(slug)} and r.project_ref = ${sqlLiteral(projectRef)}
  )
  select jsonb_build_object(
    'run', (select to_jsonb(tr) from target_run tr),
    'students', coalesce((
      select jsonb_agg(jsonb_build_object(
        'logical_id', a.logical_id,
        'kind', a.kind,
        'state', a.state,
        'user_id', a.user_id,
        'display_name', coalesce(nullif(btrim(p.display_name), ''), nullif(btrim(p.full_name), ''), a.display_name),
        'phone', a.phone,
        'annual_student_record_id', a.annual_student_record_id,
        'source_run_id', a.source_run_id,
        'owning_run_id', coalesce(a.source_run_id, a.run_id),
        'shared', coalesce(sh.academy_count, 0) > 1,
        'academies', coalesce(sh.academies, jsonb_build_array(tr.academy_slug)),
        'source_ready', (
          a.source_run_id is null or exists (
            select 1 from edra_private.dev_runs sr
            join edra_private.dev_accounts sa on sa.run_id = sr.id and sa.user_id = a.user_id
            where sr.id = a.source_run_id and sr.state = 'ready' and sr.project_ref = tr.project_ref
              and sr.developer_id = tr.developer_id and sa.source_run_id is null and sa.kind = 'student'
              and sa.state in ('created', 'loaded') and sa.phone = a.phone
          )
        )
      ) order by a.logical_id)
      from target_run tr
      join edra_private.dev_accounts a on a.run_id = tr.id
      left join public.profiles p on p.id = a.user_id
      left join lateral (
        select count(*)::integer as academy_count,
          coalesce(jsonb_agg(ac.slug order by orun.ready_at desc, orun.id), '[]'::jsonb) as academies
        from edra_private.dev_accounts oa
        join edra_private.dev_runs orun on orun.id = oa.run_id
        join public.academies ac on ac.id = orun.academy_id
        where oa.user_id = a.user_id and oa.kind = 'student' and oa.state = 'loaded'
          and orun.state = 'ready' and orun.project_ref = tr.project_ref and orun.developer_id = tr.developer_id
      ) sh on true
      where a.kind = 'student'
    ), '[]'::jsonb)
  ) as result;`;
}

/**
 * Updates sealed credential ciphertext on the owning primary student row (and any shared mirror rows) atomically,
 * and either opens a time-limited direct-login window (`loginWindowMinutes`) or revokes any existing window (`revokeWindow`).
 */
export function updateSealedCredentialSql(projectRef, owningRunId, userId, ciphertext, { loginWindowMinutes = null, revokeWindow = false } = {}) {
  let windowCte = "";
  if (loginWindowMinutes !== null) {
    if (!Number.isInteger(loginWindowMinutes) || loginWindowMinutes < MIN_TTL_MINUTES || loginWindowMinutes > MAX_TTL_MINUTES) {
      throw new Error(`loginWindowMinutes must be an integer between ${MIN_TTL_MINUTES} and ${MAX_TTL_MINUTES}.`);
    }
    windowCte = `, login_window as (
    insert into edra_private.dev_student_login_windows (run_id, user_id, issued_at, expires_at)
    select o.run_id, o.user_id, now(), now() + make_interval(mins => ${loginWindowMinutes})
    from owning o
    on conflict (user_id) do update
      set run_id = excluded.run_id,
          issued_at = excluded.issued_at,
          expires_at = excluded.expires_at
    returning user_id
  )`;
  } else if (revokeWindow) {
    windowCte = `, login_window as (
    delete from edra_private.dev_student_login_windows w
    using owning o
    where w.user_id = o.user_id
    returning w.user_id
  )`;
  }
  return `with owning as (
    select a.run_id, a.user_id
    from edra_private.dev_accounts a
    join edra_private.dev_runs r on r.id = a.run_id
    where a.run_id = '${uuid(owningRunId, "Owning run ID")}'
      and a.user_id = '${uuid(userId, "Student user ID")}'
      and a.kind = 'student'
      and a.source_run_id is null
      and a.state in ('created', 'loaded')
      and r.state = 'ready'
      and r.project_ref = ${sqlLiteral(projectRef)}
  ), updated as (
    update edra_private.dev_accounts a
    set credential_ciphertext = ${sqlLiteral(ciphertext)}, updated_at = now()
    from owning o
    where a.user_id = o.user_id and a.kind = 'student'
      and (a.run_id = o.run_id or a.source_run_id = o.run_id)
    returning a.run_id, a.logical_id
  )${windowCte}
  select jsonb_build_object('updated', (select count(*)::integer from updated)${windowCte ? ", 'login_window', (select count(*)::integer from login_window)" : ""}) as result;`;
}

/**
 * Resolves a persona selector over registered synthetic student accounts:
 *   - `all`: every loaded synthetic student of the run (optionally capped by `limit`)
 *   - `shared`: every shared multi-academy student
 *   - `karim` | `shared:karim`: shared student matching "karim" (by displayName or logicalId), falling back to primary shared student
 *   - `account:student:...` or `student:01`: exact logical account ID
 *   - substring: case-insensitive displayName or logicalId match
 */
export function selectStudentAccounts(students, { persona = "shared:karim", limit = null } = {}) {
  const eligible = students.filter((s) => s.kind === "student" && s.state === "loaded" && s.source_ready !== false);
  const query = String(persona ?? "shared:karim").trim();
  if (!query) throw new Error("--persona must be non-empty (e.g. all, shared, shared:karim, student:01, or a name).");

  let matched;
  const lower = query.toLowerCase();
  if (lower === "all") {
    matched = eligible;
  } else if (lower === "shared") {
    matched = eligible.filter((s) => s.shared);
  } else if (lower === "karim" || lower === "shared:karim") {
    const sharedOnes = eligible.filter((s) => s.shared);
    const namedKarim = sharedOnes.filter((s) => s.display_name?.toLowerCase().includes("karim") || s.logical_id?.toLowerCase().includes("karim"));
    matched = namedKarim.length > 0
      ? namedKarim
      : sharedOnes.length > 0
        ? [sharedOnes[0]]
        : eligible.filter((s) => s.display_name?.toLowerCase().includes("karim"));
  } else if (/^account:student:[a-z0-9-]+$/.test(query)) {
    matched = eligible.filter((s) => s.logical_id === query);
  } else if (/^student:[a-z0-9-]+$/.test(query)) {
    const target = `account:${query}`;
    matched = eligible.filter((s) => s.logical_id === target);
  } else {
    matched = eligible.filter((s) =>
      s.display_name?.toLowerCase().includes(lower)
      || s.logical_id?.toLowerCase().includes(lower)
      || s.annual_student_record_id === query);
  }

  if (limit !== null && limit !== undefined) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new Error("--limit must be an integer between 1 and 500.");
    }
    matched = matched.slice(0, limit);
  }
  return matched;
}

/** Strips all plaintext secrets from a bundle/result for safe terminal output. */
export function redactStudentEntry(entry) {
  return {
    logicalId: entry.logicalId,
    displayName: entry.displayName,
    maskedPhone: maskPhone(entry.phone),
    shared: Boolean(entry.shared),
    academies: entry.academies,
    studentAppUrls: entry.studentAppUrls,
    handoffCommand: entry.handoffCommand,
    passwordRedacted: true,
  };
}

/**
 * Reissues fresh CSPRNG passwords for selected registered synthetic student accounts and exports them
 * to a protected mode-0600 local file outside the checkout. Defaults to read-only dry-run unless `apply: true`.
 */
export async function reissueStudentCredentials({
  runSql,
  admin = null,
  target,
  key = null,
  slug,
  persona = "shared:karim",
  limit = null,
  ttlMinutes = DEFAULT_TTL_MINUTES,
  studentOrigin = DEFAULT_STUDENT_ORIGIN,
  outFile = null,
  apply = false,
  handoffOnly = false,
  env = process.env,
  repoRoot = null,
  now = new Date(),
  passwordGenerator = randomPassword,
}) {
  assertLocalOnly(env);
  if (!Number.isInteger(ttlMinutes) || ttlMinutes < MIN_TTL_MINUTES || ttlMinutes > MAX_TTL_MINUTES) {
    throw new Error(`--ttl-minutes must be an integer between ${MIN_TTL_MINUTES} and ${MAX_TTL_MINUTES}.`);
  }
  const safeOrigin = checkStudentOrigin(studentOrigin);
  const filePath = handoffOnly ? null : resolveProtectedCredentialPath({ outFile, slug, env, repoRoot, now });

  const queried = (await runSql(studentAccountsSql(target.projectRef, slug)))[0]?.result;
  if (!queried?.run) {
    throw new Error(`Academy "${slug}" is not a registered synthetic run of project ${target.projectRef}.`);
  }
  if (queried.run.state !== "ready") {
    throw new Error(`Run for "${slug}" is in state "${queried.run.state}", expected "ready".`);
  }
  if (queried.run.locked) {
    throw new Error(`Run for "${slug}" currently holds a lock; wait for it to finish.`);
  }

  const invalidNonStudents = (queried.students ?? []).filter((s) => s.kind !== "student");
  if (invalidNonStudents.length > 0) {
    throw new Error("Refused: non-student accounts appeared in synthetic student scope.");
  }

  const selected = selectStudentAccounts(queried.students ?? [], { persona, limit });
  if (selected.length === 0) {
    throw new Error(`No eligible registered synthetic student matched persona "${persona}" in academy "${slug}".`);
  }

  const issuedAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000).toISOString();

  const previewEntries = selected.map((s) => {
    const academies = Array.isArray(s.academies) && s.academies.length ? s.academies : [slug];
    return {
      logicalId: s.logical_id,
      displayName: s.display_name,
      phone: s.phone,
      shared: Boolean(s.shared),
      academies,
      owningRunId: s.owning_run_id,
      studentAppUrls: academies.map((ac) => `${safeOrigin}/${ac}`),
      handoffCommand: `npm run dev:agent -- open ${slug} ${s.logical_id}`,
    };
  });

  if (!apply || handoffOnly) {
    return {
      ok: true,
      mode: handoffOnly ? "handoff" : "dry-run",
      applied: false,
      academy: { slug, name: queried.run.academy_name, runId: queried.run.id },
      persona,
      issuedAt,
      expiresAt,
      ttlMinutes,
      credentialFile: filePath,
      fileMode: filePath ? "0600" : null,
      externalDeliverySuppressed: true,
      count: previewEntries.length,
      students: previewEntries.map(redactStudentEntry),
      rotationGuidance: `Run with --apply to rotate Auth passwords and write the 0600 file, or use the password-free handoffCommand via dev:agent. Rotate and delete after testing with: npm run dev:v9 -- credentials revoke --project ${target.projectRef} --slug ${slug} --persona ${persona} --apply`,
    };
  }

  if (!key) throw new Error("EDRA_DEV_ACADEMY_ENCRYPTION_KEY is required to re-seal rotated credentials.");
  const authAdmin = admin ?? createClient(target.url, target.serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

  const fileEntries = [];
  for (const s of selected) {
    const newPassword = passwordGenerator();
    const { error } = await authAdmin.auth.admin.updateUserById(s.user_id, { password: newPassword });
    if (error) {
      throw new Error(`Auth password reissue failed for ${s.logical_id} (${error.code ?? error.status ?? "error"}).`);
    }
    const ciphertext = encryptSecret(key, newPassword, {
      purpose: "account-password",
      projectRef: target.projectRef,
      runId: s.owning_run_id,
      userId: s.user_id,
    });
    const updated = (await runSql(updateSealedCredentialSql(target.projectRef, s.owning_run_id, s.user_id, ciphertext, { loginWindowMinutes: ttlMinutes })))[0]?.result;
    if (!updated?.updated || updated.updated < 1) {
      throw new Error(`Failed to update sealed registry credential for ${s.logical_id}.`);
    }
    const academies = Array.isArray(s.academies) && s.academies.length ? s.academies : [slug];
    fileEntries.push({
      logicalId: s.logical_id,
      displayName: s.display_name,
      phone: s.phone,
      password: newPassword,
      shared: Boolean(s.shared),
      academies,
      owningRunId: s.owning_run_id,
      studentAppUrls: academies.map((ac) => `${safeOrigin}/${ac}`),
      handoffCommand: `npm run dev:agent -- open ${slug} ${s.logical_id}`,
    });
  }

  const bundle = {
    schema: CREDENTIAL_BUNDLE_SCHEMA,
    schemaVersion: CREDENTIAL_BUNDLE_SCHEMA_VERSION,
    mode: "reissue",
    academy: { slug, name: queried.run.academy_name, runId: queried.run.id },
    persona,
    issuedAt,
    expiresAt,
    oneTimeUse: true,
    externalDeliverySuppressed: true,
    studentAppOrigin: safeOrigin,
    warning: "LOCAL-ONLY SYNTHETIC CREDENTIALS. Do not commit, paste into chat, or log. Revoke/rotate after testing.",
    students: fileEntries,
  };
  writeProtectedCredentialFile(filePath, bundle);

  // Return strictly redacted summary — NEVER return plaintext passwords or full phone numbers!
  return {
    ok: true,
    mode: "reissue",
    applied: true,
    academy: { slug, name: queried.run.academy_name, runId: queried.run.id },
    persona,
    issuedAt,
    expiresAt,
    ttlMinutes,
    credentialFile: filePath,
    fileMode: "0600",
    externalDeliverySuppressed: true,
    count: fileEntries.length,
    students: fileEntries.map(redactStudentEntry),
    revokeCommand: `npm run dev:v9 -- credentials revoke --project ${target.projectRef} --slug ${slug} --persona ${persona} --file ${filePath} --apply`,
  };
}

/**
 * Revokes exported synthetic student credentials: rotates Auth passwords to fresh unexported CSPRNG passwords
 * (re-sealed in dev_accounts so preview/agent keep working) and deletes the local credential file if provided.
 */
export async function revokeStudentCredentials({
  runSql,
  admin = null,
  target,
  key = null,
  slug,
  persona = "shared:karim",
  limit = null,
  credentialFile = null,
  apply = false,
  env = process.env,
  passwordGenerator = randomPassword,
}) {
  assertLocalOnly(env);
  const queried = (await runSql(studentAccountsSql(target.projectRef, slug)))[0]?.result;
  if (!queried?.run || queried.run.state !== "ready") {
    throw new Error(`Academy "${slug}" is not a ready registered synthetic run of project ${target.projectRef}.`);
  }
  const selected = selectStudentAccounts(queried.students ?? [], { persona, limit });
  if (selected.length === 0) {
    throw new Error(`No eligible registered synthetic student matched persona "${persona}" in academy "${slug}".`);
  }

  if (!apply) {
    return {
      ok: true,
      mode: "revoke-dry-run",
      applied: false,
      academy: { slug, runId: queried.run.id },
      count: selected.length,
      accounts: selected.map((s) => ({ logicalId: s.logical_id, maskedPhone: maskPhone(s.phone), shared: Boolean(s.shared) })),
      credentialFileToDelete: credentialFile,
    };
  }

  if (!key) throw new Error("EDRA_DEV_ACADEMY_ENCRYPTION_KEY is required to re-seal rotated credentials.");
  const authAdmin = admin ?? createClient(target.url, target.serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

  for (const s of selected) {
    const freshPassword = passwordGenerator();
    const { error } = await authAdmin.auth.admin.updateUserById(s.user_id, { password: freshPassword });
    if (error) throw new Error(`Auth password rotation failed for ${s.logical_id}.`);
    const ciphertext = encryptSecret(key, freshPassword, {
      purpose: "account-password",
      projectRef: target.projectRef,
      runId: s.owning_run_id,
      userId: s.user_id,
    });
    const updated = (await runSql(updateSealedCredentialSql(target.projectRef, s.owning_run_id, s.user_id, ciphertext, { revokeWindow: true })))[0]?.result;
    if (!updated?.updated || updated.updated < 1) {
      throw new Error(`Failed to re-seal rotated credential for ${s.logical_id}.`);
    }
  }

  let deletedLocalFile = false;
  if (credentialFile && existsSync(credentialFile)) {
    const resolvedDir = resolve(credentialsDir(env));
    const resolvedFile = resolve(credentialFile);
    const insideCredDir = !relative(resolvedDir, resolvedFile).startsWith("..") && !isAbsolute(relative(resolvedDir, resolvedFile));
    if (!insideCredDir && !resolvedFile.endsWith(".json")) {
      throw new Error("Refused to delete non-JSON file outside credentials directory.");
    }
    rmSync(resolvedFile, { force: true });
    deletedLocalFile = true;
  }

  return {
    ok: true,
    mode: "revoke",
    applied: true,
    academy: { slug, runId: queried.run.id },
    rotatedCount: selected.length,
    accounts: selected.map((s) => ({ logicalId: s.logical_id, maskedPhone: maskPhone(s.phone), shared: Boolean(s.shared) })),
    deletedLocalFile,
  };
}

/** Lists local credential bundles in `~/.config/edra/student-credentials/` with redacted metadata only (no secrets). */
export function listLocalCredentialBundles({ env = process.env, now = new Date(), purgeExpired = false } = {}) {
  assertLocalOnly(env);
  const dir = credentialsDir(env);
  if (!existsSync(dir)) return { dir, bundles: [], purged: 0 };
  let purged = 0;
  const bundles = [];
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const full = join(dir, name);
    try {
      const parsed = JSON.parse(readFileSync(full, "utf8"));
      const expired = parsed.expiresAt ? Date.parse(parsed.expiresAt) <= now.getTime() : false;
      if (purgeExpired && expired) {
        rmSync(full, { force: true });
        purged += 1;
        continue;
      }
      bundles.push({
        file: full,
        mode: (statSync(full).mode & 0o777).toString(8).padStart(4, "0"),
        academy: parsed.academy?.slug ?? null,
        persona: parsed.persona ?? null,
        issuedAt: parsed.issuedAt ?? null,
        expiresAt: parsed.expiresAt ?? null,
        expired,
        studentCount: Array.isArray(parsed.students) ? parsed.students.length : 0,
      });
    } catch {
      bundles.push({ file: full, corrupt: true });
    }
  }
  return { dir, bundles, purged };
}
