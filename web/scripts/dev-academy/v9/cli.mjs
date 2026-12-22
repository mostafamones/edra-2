#!/usr/bin/env node
// Edra V9 Fixture, Bounded AI Text Backfill, Secure Student Credential Reissue, and Slug Assessment CLI.
//
// Usage (from web/):
//   npm run dev:v9 -- validate       [--fixture FILE] [--text FILE] [--seed TEXT] [--reference-date YYYY-MM-DD]
//   npm run dev:v9 -- preview        [--fixture FILE] [--text FILE] [--seed TEXT] [--reference-date YYYY-MM-DD] [--out scripts/dev-academy/out/NAME.json]
//   npm run dev:v9 -- generate-text  [--fixture FILE] [--seed TEXT] [--reference-date YYYY-MM-DD] [--offline] [--prompt-note TEXT] [--timeout-ms N] [--out FILE] [--env FILE]
//   npm run dev:v9 -- apply          [--fixture FILE] [--text FILE] [--seed TEXT] [--reference-date YYYY-MM-DD] [--academy SLUG] [--secondary SLUG] [--apply]
//   npm run dev:v9 -- credentials    <reissue|handoff|revoke|list> [options]
//   npm run dev:v9 -- rename-slug    --from SLUG --to SLUG [--project REF --env FILE] [--dry-run]
//
// Also reachable via `npm run dev:academy -- fixture <subcommand> ...`.
// Default reference horizon: actual execution date/time in Africa/Cairo (`--reference-date` overrides for reproducible runs).

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";

import { createSqlRunner, managementToken, resolveTarget } from "../connection.mjs";
import { loadKey } from "../credentials.mjs";
import { DEFAULTS, buildScenario } from "../scenario.mjs";
import { isCalendarDate } from "../time.mjs";
import {
  DEFAULT_V9_FIXTURE_PATH,
  compileV9Fixture,
  loadDefaultV9Fixture,
  resolveV9Horizon,
} from "./compiler.mjs";
import {
  DEFAULT_STUDENT_ORIGIN,
  DEFAULT_TTL_MINUTES,
  listLocalCredentialBundles,
  reissueStudentCredentials,
  revokeStudentCredentials,
} from "./credentials-flow.mjs";
import { V9_RECIPE_VERSION } from "./schema.mjs";
import { assessAcademySlugRename } from "./slug-rename.mjs";
import { DEFAULT_TIMEOUT_MS, generateV9TextPayload } from "./text-generator.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEV_ACADEMY_DIR = resolve(HERE, "..");
const WEB_DIR = resolve(HERE, "../../..");
const REPO_ROOT = resolve(WEB_DIR, "..");
const OUT_DIR = resolve(DEV_ACADEMY_DIR, "out");
const DEV_DATA_CLI = join(WEB_DIR, "scripts", "dev-data", "cli.mjs");

const PROJECT_PATTERN = /^[a-z]{20}$/;
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export class V9UsageError extends Error {}

export const V9_USAGE = [
  "Usage: npm run dev:v9 -- <subcommand> [options]",
  "  validate       [--fixture FILE] [--text FILE] [--seed TEXT] [--reference-date YYYY-MM-DD]",
  "  preview        [--fixture FILE] [--text FILE] [--seed TEXT] [--reference-date YYYY-MM-DD] [--out scripts/dev-academy/out/NAME.json]",
  "  generate-text  [--fixture FILE] [--seed TEXT] [--reference-date YYYY-MM-DD] [--offline] [--prompt-note TEXT] [--timeout-ms N] [--out scripts/dev-academy/out/NAME.json] [--env FILE]",
  "  apply          [--fixture FILE] [--text FILE] [--seed TEXT] [--reference-date YYYY-MM-DD] [--academy SLUG] [--secondary SLUG] [--apply]",
  "  credentials    reissue|handoff|revoke --project REF --slug SLUG [--persona shared:karim|shared|all|student:01] [--limit N] [--ttl-minutes 60] [--student-origin URL] [--out PATH_OUTSIDE_REPO] [--file PATH] [--apply] [--env FILE]",
  "  credentials    list [--purge-expired]",
  "  rename-slug    --from SLUG --to SLUG [--project REF --env FILE] [--dry-run]",
].join("\n");

function loadEnv(envFile, baseEnv = process.env) {
  const path = envFile ? resolve(envFile) : resolve(WEB_DIR, ".env.local");
  if (!existsSync(path)) {
    if (envFile) throw new V9UsageError(`--env not found: ${envFile}`);
    return { ...baseEnv };
  }
  return { ...baseEnv, ...parseEnv(readFileSync(path, "utf8")) };
}

function checkOutInOutDir(value) {
  const target = resolve(value);
  const rel = relative(OUT_DIR, target);
  if (rel.split(sep)[0] === ".." || isAbsolute(rel) || !rel.endsWith(".json")) {
    throw new V9UsageError("--out must be a .json file inside scripts/dev-academy/out/");
  }
  return target;
}

function readJsonFile(path, label) {
  const full = resolve(path);
  if (!existsSync(full)) throw new V9UsageError(`${label} not found: ${path}`);
  try {
    return JSON.parse(readFileSync(full, "utf8"));
  } catch {
    throw new V9UsageError(`${label} is not valid JSON: ${path}`);
  }
}

function parseFlags(argv, { booleans = [], values = [] } = {}) {
  const positional = [];
  const options = {};
  const boolSet = new Set(booleans);
  const valSet = new Set(values);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (boolSet.has(name)) {
      if (options[name]) throw new V9UsageError(`${arg} may be given only once`);
      options[name] = true;
      continue;
    }
    if (!valSet.has(name)) throw new V9UsageError(`Unknown option "${arg}"`);
    if (name in options) throw new V9UsageError(`${arg} may be given only once`);
    const value = argv[++i];
    if (value === undefined || value.startsWith("--")) throw new V9UsageError(`${arg} needs a value`);
    options[name] = value;
  }
  return { positional, options };
}

function buildDeterministicV9Context({ fixturePath = null, textPath = null, seed = DEFAULTS.seed, referenceDate = null, now = new Date() }) {
  const horizon = resolveV9Horizon({ referenceDate, now });
  const fixture = fixturePath ? readJsonFile(fixturePath, "--fixture") : loadDefaultV9Fixture();
  const textPayload = textPath ? readJsonFile(textPath, "--text") : null;
  const scenario = buildScenario({
    recipeVersion: V9_RECIPE_VERSION,
    seed,
    referenceDate: horizon.referenceDate,
    fixture,
    textPayload,
    horizonSource: horizon.source,
    now,
  });
  const compiledResult = compileV9Fixture({
    fixture,
    scenario,
    textPayload,
    recipeVersion: V9_RECIPE_VERSION,
    seed,
    referenceDate: horizon.referenceDate,
    now,
  });
  return { horizon, fixture, textPayload, scenario, compiledResult };
}

function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

async function handleValidate(argv, { now }) {
  const { positional, options } = parseFlags(argv, {
    values: ["fixture", "text", "seed", "reference-date"],
  });
  if (positional.length > 0) throw new V9UsageError(`Unexpected argument "${positional[0]}"`);
  if (options["reference-date"] && !isCalendarDate(options["reference-date"])) {
    throw new V9UsageError(`--reference-date must be a real YYYY-MM-DD date, got "${options["reference-date"]}"`);
  }
  const fixture = options.fixture ? readJsonFile(options.fixture, "--fixture") : loadDefaultV9Fixture();
  const textPayload = options.text ? readJsonFile(options.text, "--text") : null;
  const horizon = resolveV9Horizon({ referenceDate: options["reference-date"] ?? null, now });
  // Build base deterministic scenario without throwing on custom fixture errors so we can report structured errors cleanly.
  const baseScenario = buildScenario({
    recipeVersion: "edra-dev-v8",
    seed: options.seed ?? DEFAULTS.seed,
    referenceDate: horizon.referenceDate,
  });
  const result = compileV9Fixture({
    fixture,
    scenario: { ...baseScenario, config: { ...baseScenario.config, recipeVersion: V9_RECIPE_VERSION } },
    textPayload,
    recipeVersion: V9_RECIPE_VERSION,
    seed: options.seed ?? DEFAULTS.seed,
    referenceDate: horizon.referenceDate,
    now,
  });

  if (!result.valid) {
    printJson({ ok: false, valid: false, horizon, errorCount: result.errors.length, errors: result.errors });
    return 1;
  }
  printJson({
    ok: true,
    valid: true,
    fixtureKey: result.compiled.fixtureKey,
    horizon: result.compiled.metadata.horizon,
    planHash: result.compiled.metadata.planHash,
    invocationId: result.compiled.metadata.invocationId,
    textProvenance: result.compiled.metadata.textProvenance,
    externalDeliverySuppressed: result.compiled.metadata.externalDeliverySuppressed,
    counts: result.compiled.counts,
  });
  return 0;
}

async function handlePreview(argv, { now }) {
  const { positional, options } = parseFlags(argv, {
    values: ["fixture", "text", "seed", "reference-date", "out"],
  });
  if (positional.length > 0) throw new V9UsageError(`Unexpected argument "${positional[0]}"`);
  if (options["reference-date"] && !isCalendarDate(options["reference-date"])) {
    throw new V9UsageError(`--reference-date must be a real YYYY-MM-DD date, got "${options["reference-date"]}"`);
  }
  const outPath = options.out ? checkOutInOutDir(options.out) : null;
  const { compiledResult } = buildDeterministicV9Context({
    fixturePath: options.fixture ?? null,
    textPath: options.text ?? null,
    seed: options.seed ?? DEFAULTS.seed,
    referenceDate: options["reference-date"] ?? null,
    now,
  });
  if (!compiledResult.valid) {
    printJson({ ok: false, errors: compiledResult.errors });
    return 1;
  }
  const { compiled } = compiledResult;
  if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(compiled, null, 2)}\n`);
  }
  printJson({
    ok: true,
    fixtureKey: compiled.fixtureKey,
    metadata: compiled.metadata,
    academies: compiled.academies,
    counts: compiled.counts,
    sharedStudents: compiled.domains.sharedMultiAcademyStudent.students.map((s) => ({
      key: s.key,
      personaKey: s.personaKey,
      sourceStudentKey: s.sourceStudentKey,
      primaryAcademy: s.primaryAcademy.slug,
      secondaryAcademy: s.secondaryAcademy.slug,
      distinctRecordIds: s.primaryAcademy.annualRecordId !== s.secondaryAcademy.annualRecordId,
      externalDeliverySuppressed: s.externalDeliverySuppressed,
    })),
    textSlotCount: compiled.textSlots.length,
    applyPlan: {
      planHash: compiled.applyPlan.planHash,
      invocationId: compiled.applyPlan.invocationId,
      idempotent: compiled.applyPlan.idempotent,
      devDataOperationCount: compiled.applyPlan.devDataOperations.length,
      transactionalLoaderSections: compiled.applyPlan.transactionalLoaderSections,
    },
    ...(outPath ? { wrotePreview: relative(process.cwd(), outPath) } : {}),
  });
  return 0;
}

async function handleGenerateText(argv, { env, now, fetcher }) {
  const { positional, options } = parseFlags(argv, {
    booleans: ["offline"],
    values: ["fixture", "seed", "reference-date", "prompt-note", "timeout-ms", "out", "env"],
  });
  if (positional.length > 0) throw new V9UsageError(`Unexpected argument "${positional[0]}"`);
  if (options["reference-date"] && !isCalendarDate(options["reference-date"])) {
    throw new V9UsageError(`--reference-date must be a real YYYY-MM-DD date, got "${options["reference-date"]}"`);
  }
  const timeoutMs = options["timeout-ms"] ? Number(options["timeout-ms"]) : DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 300_000) {
    throw new V9UsageError("--timeout-ms must be an integer between 1000 and 300000");
  }
  const outPath = options.out ? checkOutInOutDir(options.out) : join(OUT_DIR, "v9-text-payload.json");
  const mode = options.offline ? "offline" : "model";
  const resolvedEnv = mode === "offline" ? {} : loadEnv(options.env ?? null, env);

  // Build authoritative deterministic records FIRST; AI fills ONLY bounded contextual text slots afterward.
  const { compiledResult } = buildDeterministicV9Context({
    fixturePath: options.fixture ?? null,
    textPath: null,
    seed: options.seed ?? DEFAULTS.seed,
    referenceDate: options["reference-date"] ?? null,
    now,
  });
  if (!compiledResult.valid) {
    printJson({ ok: false, errors: compiledResult.errors });
    return 1;
  }

  const generated = await generateV9TextPayload({
    compiled: compiledResult.compiled,
    mode,
    env: resolvedEnv,
    promptNote: options["prompt-note"] ?? "",
    timeoutMs,
    fetcher,
  });

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(generated.payload, null, 2)}\n`);

  printJson({
    ok: true,
    mode: generated.mode,
    model: generated.model,
    durationMs: generated.durationMs,
    usage: generated.usage,
    horizon: generated.payload.horizon,
    slotCount: generated.payload.slots.length,
    wroteTextPayload: relative(process.cwd(), outPath),
    databaseWritten: false,
    nextSteps: [
      `Validate: npm run dev:v9 -- validate --text ${relative(WEB_DIR, outPath)}${options["reference-date"] ? ` --reference-date ${options["reference-date"]}` : ""}`,
      `Preview apply: npm run dev:v9 -- apply --text ${relative(WEB_DIR, outPath)}${options["reference-date"] ? ` --reference-date ${options["reference-date"]}` : ""}`,
    ],
  });
  return 0;
}

async function handleApply(argv, { now }) {
  const { positional, options } = parseFlags(argv, {
    booleans: ["apply", "offline-plan"],
    values: ["fixture", "text", "seed", "reference-date", "academy", "secondary"],
  });
  if (positional.length > 0) throw new V9UsageError(`Unexpected argument "${positional[0]}"`);
  if (options["reference-date"] && !isCalendarDate(options["reference-date"])) {
    throw new V9UsageError(`--reference-date must be a real YYYY-MM-DD date, got "${options["reference-date"]}"`);
  }
  const { compiledResult } = buildDeterministicV9Context({
    fixturePath: options.fixture ?? null,
    textPath: options.text ?? null,
    seed: options.seed ?? DEFAULTS.seed,
    referenceDate: options["reference-date"] ?? null,
    now,
  });
  if (!compiledResult.valid) {
    printJson({ ok: false, errors: compiledResult.errors });
    return 1;
  }
  const { compiled } = compiledResult;

  // Pure offline dry-run plan (no local Edra server required) when --offline-plan is passed without --apply.
  if (options["offline-plan"]) {
    if (options.apply) throw new V9UsageError("--offline-plan cannot be combined with --apply");
    printJson({
      ok: true,
      mode: "offline-plan",
      applied: false,
      horizon: compiled.metadata.horizon,
      plan: compiled.applyPlan,
    });
    return 0;
  }

  // Delegate exclusively to the reusable developer-data script (`v9-fixture`) with deterministic invocation UUID.
  const scriptArgs = [
    DEV_DATA_CLI,
    "script",
    "v9-fixture",
    "--invocation", compiled.metadata.invocationId,
    "--param", `fixture=${options.fixture ? resolve(options.fixture) : DEFAULT_V9_FIXTURE_PATH}`,
    "--param", `referenceDate=${compiled.metadata.horizon.referenceDate}`,
    "--param", `seed=${options.seed ?? DEFAULTS.seed}`,
  ];
  if (options.text) scriptArgs.push("--param", `text=${resolve(options.text)}`);
  if (options.secondary) scriptArgs.push("--param", `secondary=${options.secondary}`);
  if (options.academy) scriptArgs.push("--academy", options.academy);
  if (options.apply) scriptArgs.push("--apply");

  const run = spawnSync(process.execPath, scriptArgs, { cwd: WEB_DIR, encoding: "utf8" });
  if (run.stderr) process.stderr.write(run.stderr);
  if (run.stdout) process.stdout.write(run.stdout);
  return run.status ?? 1;
}

async function handleCredentials(argv, { env, now }) {
  const [sub, ...rest] = argv;
  if (!["reissue", "handoff", "revoke", "list"].includes(sub)) {
    throw new V9UsageError(`Unknown credentials subcommand "${sub ?? ""}"; expected reissue, handoff, revoke, or list`);
  }
  if (sub === "list") {
    const { positional, options } = parseFlags(rest, { booleans: ["purge-expired"] });
    if (positional.length > 0) throw new V9UsageError(`Unexpected argument "${positional[0]}"`);
    const summary = listLocalCredentialBundles({ env, now, purgeExpired: Boolean(options["purge-expired"]) });
    printJson({ ok: true, ...summary });
    return 0;
  }

  const { positional, options } = parseFlags(rest, {
    booleans: ["apply", "dry-run"],
    values: ["project", "slug", "persona", "limit", "ttl-minutes", "student-origin", "out", "file", "env"],
  });
  if (positional.length > 0) throw new V9UsageError(`Unexpected argument "${positional[0]}"`);
  if (options.apply && options["dry-run"]) throw new V9UsageError("Pass --apply or --dry-run, not both");
  if (!options.project || !PROJECT_PATTERN.test(options.project)) {
    throw new V9UsageError("--project must be a 20-character lowercase project ref");
  }
  if (!options.slug || !SLUG_PATTERN.test(options.slug)) {
    throw new V9UsageError("--slug must be a valid academy slug");
  }
  const limit = options.limit ? Number(options.limit) : null;
  const ttlMinutes = options["ttl-minutes"] ? Number(options["ttl-minutes"]) : DEFAULT_TTL_MINUTES;
  const resolvedEnv = loadEnv(options.env ?? null, env);
  const target = resolveTarget(options.project, resolvedEnv);
  const runSql = createSqlRunner(options.project, { token: managementToken(resolvedEnv) });

  if (sub === "revoke") {
    const key = options.apply ? loadKey(resolvedEnv) : null;
    const result = await revokeStudentCredentials({
      runSql,
      target,
      key,
      slug: options.slug,
      persona: options.persona ?? "shared:karim",
      limit,
      credentialFile: options.file ?? null,
      apply: Boolean(options.apply),
      env: resolvedEnv,
    });
    printJson(result);
    return 0;
  }

  const key = options.apply && sub === "reissue" ? loadKey(resolvedEnv) : null;
  const result = await reissueStudentCredentials({
    runSql,
    target,
    key,
    slug: options.slug,
    persona: options.persona ?? "shared:karim",
    limit,
    ttlMinutes,
    studentOrigin: options["student-origin"] ?? DEFAULT_STUDENT_ORIGIN,
    outFile: options.out ?? null,
    apply: Boolean(options.apply),
    handoffOnly: sub === "handoff",
    env: resolvedEnv,
    repoRoot: REPO_ROOT,
    now,
  });
  printJson(result);
  return 0;
}

async function handleRenameSlug(argv, { env }) {
  const { positional, options } = parseFlags(argv, {
    booleans: ["dry-run"],
    values: ["from", "to", "project", "env"],
  });
  if (positional.length > 0) throw new V9UsageError(`Unexpected argument "${positional[0]}"`);
  if (!options.from) throw new V9UsageError("--from is required");
  if (!options.to) throw new V9UsageError("--to is required");

  let runSql = null;
  if (options.project) {
    if (!PROJECT_PATTERN.test(options.project)) throw new V9UsageError("--project must be a 20-character lowercase project ref");
    const resolvedEnv = loadEnv(options.env ?? null, env);
    resolveTarget(options.project, resolvedEnv);
    runSql = createSqlRunner(options.project, { token: managementToken(resolvedEnv) });
  }

  const assessment = await assessAcademySlugRename({
    fromSlug: options.from,
    toSlug: options.to,
    projectRef: options.project ?? null,
    runSql,
  });
  printJson({ ok: assessment.canExecute, readOnly: true, ...assessment });
  return assessment.canExecute ? 0 : 1;
}

export async function runV9Cli(argv, { env = process.env, now = new Date(), fetcher = fetch } = {}) {
  const [subcommand, ...rest] = argv;
  try {
    switch (subcommand) {
      case "validate":
        return await handleValidate(rest, { now });
      case "preview":
        return await handlePreview(rest, { now });
      case "generate-text":
      case "generate":
        return await handleGenerateText(rest, { env, now, fetcher });
      case "apply":
        return await handleApply(rest, { now });
      case "credentials":
        return await handleCredentials(rest, { env, now });
      case "rename-slug":
        return await handleRenameSlug(rest, { env });
      default:
        throw new V9UsageError(subcommand ? `Unknown V9 subcommand "${subcommand}"` : "Missing V9 subcommand");
    }
  } catch (error) {
    if (error instanceof V9UsageError) {
      process.stderr.write(`${error.message}\n${V9_USAGE}\n`);
      return 2;
    }
    process.stderr.write(`v9 ${subcommand ?? ""} failed: ${error?.message ?? String(error)}\n`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runV9Cli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
