#!/usr/bin/env node
// Dev academy CLI. dry-run is pure. create, inspect and verify act on one allow-listed cloud project and read
// credentials from the environment or an env file; credential values are never printed.
//   dry-run  [--recipe ID] [--reference-date YYYY-MM-DD] [--seed TEXT] [--students 20|300] [--out FILE.json]
//   create   --project REF --run UUID --developer UUID [--recipe ID] [--reference-date ...] [--seed ...] [--students 20|300] [--env FILE]
//   inspect  --project REF --run UUID [--env FILE]
//   verify   --project REF --run UUID --mode baseline|integrity [--recipe ID] [--reference-date ...] [--seed ...] [--students 20|300] [--env FILE]
// Without --recipe, create and verify use the recipe a registered run was created with, else the latest recipe.
//   reset    --project REF --run UUID --dry-run [--env FILE]   (read-only impact report; destructive reset is refused)
//   refresh  --project REF --slug SLUG --reference-date YYYY-MM-DD (--dry-run | --apply --expect-hash HASH) [--discard-external UUID,...] [--discard-student-link USER_UUID,...] [--recipe ID] [--env FILE]
// --out writes only inside the gitignored out/ folder.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";

import { createSqlRunner, managementToken, resolveTarget } from "./connection.mjs";
import { loadKey } from "./credentials.mjs";
import { createRun, probeDeliveryGuard, repositoryMigrations } from "./create.mjs";
import { verifyExamples } from "./examples.mjs";
import { applyRefresh, currentCounts, planRefresh, recordChanges, REFRESH_RECIPES, studentRecordsSql } from "./refresh.mjs";
import { inspectRun } from "./inspect.mjs";
import { resetDryRun } from "./reset.mjs";
import { runRowSql, scenarioHash } from "./registry.mjs";
import { DEFAULTS, IDENTITY_RECIPES, RECIPE_VERSIONS, buildScenario, validateScenario } from "./scenario.mjs";
import { isCalendarDate } from "./time.mjs";
import { expectedCounts, MODES, verifyRun } from "./verify.mjs";
import { runV9Cli } from "./v9/cli.mjs";
import { resolveV9Horizon } from "./v9/compiler.mjs";
import { V9_RECIPE_VERSION } from "./v9/schema.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(HERE, "out");
const MIGRATIONS = join(HERE, "../../supabase/migrations");
const ACTIONS = new Set(["dry-run", "create", "inspect", "verify", "reset", "refresh", "fixture"]);
const SCENARIO_OPTIONS = ["--recipe", "--reference-date", "--seed", "--students"];
const ALLOWED = {
  "dry-run": [...SCENARIO_OPTIONS, "--identity", "--out", "--fixture", "--text"],
  create: ["--project", "--run", "--developer", ...SCENARIO_OPTIONS, "--academy-name", "--slug", "--env"],
  inspect: ["--project", "--run", "--env"],
  verify: ["--project", "--run", "--mode", ...SCENARIO_OPTIONS, "--env"],
  reset: ["--project", "--run", "--env", "--dry-run", "--confirm-run", "--impact-hash"],
  refresh: ["--project", "--slug", "--recipe", "--reference-date", "--dry-run", "--apply", "--expect-hash", "--discard-external", "--discard-student-link", "--env"],
  fixture: [],
};
const REQUIRED = {
  create: ["--project", "--run", "--developer"], inspect: ["--project", "--run"], verify: ["--project", "--run", "--mode"], reset: ["--project", "--run"],
  refresh: ["--project", "--slug"],
};
const KNOWN = new Set(Object.values(ALLOWED).flat());
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PROJECT = /^[a-z]{20}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const RESET_REFUSAL = "Destructive reset is not enabled in this version. It requires a separately approved reset brief with the reviewed child-first table list, trigger exceptions, cyclic pointer handling and encrypted backup location.";
const USAGE = [
  "Usage: npm run dev:academy -- <action> [options]",
  "  dry-run  [--recipe ID] [--reference-date YYYY-MM-DD] [--seed TEXT] [--students 20|300] [--identity RECIPE] [--fixture FILE] [--text FILE] [--out scripts/dev-academy/out/NAME.json]",
  "  create   --project REF --run UUID --developer UUID [--recipe ID] [--reference-date YYYY-MM-DD] [--seed TEXT] [--students 20|300] [--academy-name TEXT] [--slug TEXT] [--env FILE]",
  "  inspect  --project REF --run UUID [--env FILE]",
  "  verify   --project REF --run UUID --mode baseline|integrity [--recipe ID] [--reference-date YYYY-MM-DD] [--seed TEXT] [--students 20|300] [--env FILE]",
  `  recipes: ${RECIPE_VERSIONS.join(", ")} (default ${DEFAULTS.recipeVersion}; create/verify default to a registered run's recipe; edra-dev-v9 defaults to today's Cairo horizon)`,
  "  reset    --project REF --run UUID --dry-run [--env FILE]",
  "  refresh  --project REF --slug SLUG [--reference-date YYYY-MM-DD] (--dry-run | --apply --expect-hash HASH) [--discard-external UUID,...] [--discard-student-link USER_UUID,...] [--recipe ID] [--env FILE]",
  "  fixture  <validate|preview|generate-text|apply|credentials|rename-slug> [options]  (V9 multi-domain fixture & bounded AI text backfill CLI)",
].join("\n");

class UsageError extends Error {}

export function parseArgs(argv) {
  const [action, ...rest] = argv;
  if (!ACTIONS.has(action)) throw new UsageError(`Unknown action "${action ?? ""}"`);
  if (action === "fixture") return { action, options: { args: rest } };

  const options = {
    recipe: null, referenceDate: null, referenceDateExplicit: false, seed: DEFAULTS.seed, students: undefined, out: null,
    fixture: null, text: null,
    academyName: null, slug: null, project: null, run: null, developer: null, mode: null, envFile: null,
    dryRun: false, confirmRun: null, impactHash: null, identity: null, apply: false, expectHash: null,
  };
  const seen = new Set();
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    if (!KNOWN.has(flag)) throw new UsageError(`Unknown option "${flag}"`);
    if (!ALLOWED[action].includes(flag)) throw new UsageError(`${flag} is not valid for ${action}`);
    if (seen.has(flag)) throw new UsageError(`${flag} may be given only once`);
    seen.add(flag);

    if (flag === "--dry-run" || flag === "--apply") {
      options[flag === "--apply" ? "apply" : "dryRun"] = true;
      continue;
    }
    const value = rest[++i];
    if (value === undefined || value.startsWith("--")) throw new UsageError(`${flag} needs a value`);

    switch (flag) {
      case "--recipe":
        if (!RECIPE_VERSIONS.includes(value)) throw new UsageError(`Unknown recipe "${value}"; supported recipes: ${RECIPE_VERSIONS.join(", ")}`);
        options.recipe = value;
        break;
      case "--reference-date":
        if (!isCalendarDate(value)) throw new UsageError(`--reference-date must be a real YYYY-MM-DD date, got "${value}"`);
        options.referenceDate = value;
        options.referenceDateExplicit = true;
        break;
      case "--fixture":
        options.fixture = value;
        break;
      case "--text":
        options.text = value;
        break;
      case "--seed":
        options.seed = value;
        break;
      case "--students":
        if (!["20", "300"].includes(value)) throw new UsageError(`Only --students 20 or 300 is supported, got "${value}"`);
        options.students = Number(value);
        break;
      case "--out": {
        // Keeps generated scenario files inside the gitignored folder.
        const target = resolve(value);
        const rel = relative(OUT_DIR, target);
        if (rel.split(sep)[0] === ".." || isAbsolute(rel) || !rel.endsWith(".json")) {
          throw new UsageError(`--out must be a .json file inside scripts/dev-academy/out/`);
        }
        options.out = target;
        break;
      }
      case "--academy-name":
        if (value.trim().length < 1 || value.length > 100 || value !== value.trim()) throw new UsageError("--academy-name must be 1 to 100 characters without surrounding spaces");
        options.academyName = value;
        break;
      case "--slug":
        if (value.length > 50 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)) throw new UsageError("--slug must be lowercase letters, digits and single hyphens, up to 50 characters");
        options.slug = value;
        break;
      case "--project":
        if (!PROJECT.test(value)) throw new UsageError("--project must be a 20-character lowercase project ref");
        options.project = value;
        break;
      case "--run":
      case "--developer":
        if (!UUID.test(value)) throw new UsageError(`${flag} must be a lowercase UUID`);
        options[flag === "--run" ? "run" : "developer"] = value;
        break;
      case "--mode":
        if (!MODES.has(value)) throw new UsageError(`--mode must be baseline or integrity, got "${value}"`);
        options.mode = value;
        break;
      case "--env":
        options.envFile = value;
        break;
      case "--identity":
        if (!IDENTITY_RECIPES.includes(value)) throw new UsageError(`--identity must be one of ${IDENTITY_RECIPES.join(", ")}`);
        options.identity = value;
        break;
      case "--expect-hash":
        if (!HEX64.test(value)) throw new UsageError("--expect-hash must be 64 lowercase hex characters");
        options.expectHash = value;
        break;
      case "--discard-external":
        options.discardExternal = value.split(",");
        if (!options.discardExternal.every((id) => UUID.test(id)) || new Set(options.discardExternal).size !== options.discardExternal.length) {
          throw new UsageError("--discard-external must be distinct lowercase asset UUIDs separated by commas");
        }
        break;
      case "--discard-student-link":
        options.discardStudentLinks = value.split(",");
        if (!options.discardStudentLinks.every((id) => UUID.test(id)) || new Set(options.discardStudentLinks).size !== options.discardStudentLinks.length) {
          throw new UsageError("--discard-student-link must be distinct lowercase user UUIDs separated by commas");
        }
        break;
      case "--confirm-run":
        if (!UUID.test(value)) throw new UsageError("--confirm-run must be a lowercase UUID");
        options.confirmRun = value;
        break;
      case "--impact-hash":
        if (!HEX64.test(value)) throw new UsageError("--impact-hash must be 64 lowercase hex characters");
        options.impactHash = value;
        break;
      default:
        throw new UsageError(`Unknown option "${flag}"`);
    }
  }
  for (const flag of REQUIRED[action] ?? []) {
    if (!seen.has(flag)) throw new UsageError(`${flag} is required for ${action}`);
  }
  if (action === "refresh") {
    if (options.dryRun === options.apply) throw new UsageError("refresh needs exactly one of --dry-run or --apply");
    if (options.apply !== Boolean(options.expectHash)) throw new UsageError("--apply needs --expect-hash (the registered hash the dry-run printed), and only --apply takes it");
    if (options.recipe && !REFRESH_RECIPES.includes(options.recipe)) throw new UsageError(`refresh supports --recipe ${REFRESH_RECIPES.join(", ")} only`);
    if (!options.referenceDateExplicit && options.recipe !== V9_RECIPE_VERSION) {
      throw new UsageError("--reference-date is required for refresh");
    }
  }
  if (!options.referenceDateExplicit) {
    options.referenceDate = options.recipe === V9_RECIPE_VERSION ? resolveV9Horizon().referenceDate : DEFAULTS.referenceDate;
  }
  if ((options.fixture || options.text) && options.recipe !== V9_RECIPE_VERSION) {
    throw new UsageError("--fixture and --text need --recipe edra-dev-v9");
  }
  if (options.identity && !["edra-dev-v8", V9_RECIPE_VERSION].includes(options.recipe ?? DEFAULTS.recipeVersion)) {
    throw new UsageError("--identity needs --recipe edra-dev-v8 or edra-dev-v9");
  }
  if (action === "reset") {
    if (options.dryRun && (options.confirmRun || options.impactHash)) {
      throw new UsageError("--dry-run cannot be combined with --confirm-run or --impact-hash");
    }
    if (!options.dryRun && (options.confirmRun !== options.run || !options.impactHash)) {
      throw new UsageError("reset without --dry-run needs --confirm-run equal to --run and --impact-hash");
    }
  }
  return { action, options };
}

const pct = (part, whole) => (whole ? `${Math.round((100 * part) / whole)}%` : "-");
const avg = (list) => (list.length ? (list.reduce((a, b) => a + b, 0) / list.length).toFixed(1) : "-");

/** Each assessment's maximum: the sum of its assignment parts or exam questions. */
export function assessmentMaxima(scenario) {
  const sum = (list) => list.reduce((n, x) => n + x.maxScore, 0);
  return new Map([...scenario.assignments.map((a) => [a.id, sum(a.parts)]), ...scenario.exams.map((e) => [e.id, sum(e.questions)])]);
}

// One line per student, keyed by logical key only: profile, realised attendance, hand-ins and marks over time.
// Marks are percentages of each assessment's maximum, so a 10-mark assignment weighs as much as a 100-mark exam.
function studentLines(scenario) {
  const maxOf = assessmentMaxima(scenario);
  const groupName = new Map(scenario.groups.map((g) => [g.id, g.name]));
  const groupOf = new Map(scenario.placements.map((p) => [p.studentId, p.groupId]));
  const weeks = scenario.config.teachingWeeks.count;
  const weekOf = new Map([...scenario.assignments, ...scenario.exams].map((x) => [x.id, x.week]));
  const historical = new Set(scenario.assignments.filter((a) => a.kind === "historical").map((a) => a.id));
  const items = scenario.attendancePublications.flatMap((p) => p.items);
  return scenario.students.map((s) => {
    const mine = (list) => list.filter((r) => r.studentId === s.id);
    const attended = mine(items).filter((i) => i.status === "present" || i.status === "late").length;
    const work = mine(scenario.assignmentResults).filter((r) => historical.has(r.assignmentId));
    const exams = mine(scenario.examResults);
    const marked = [...mine(scenario.assignmentResults), ...exams]
      .filter((r) => r.total !== null)
      .map((r) => ({ week: weekOf.get(r.assignmentId ?? r.examId), total: (100 * r.total) / maxOf.get(r.assignmentId ?? r.examId) }));
    const half = (early) => avg(marked.filter((m) => (m.week <= weeks / 2) === early).map((m) => m.total));
    const totals = marked.map((m) => m.total);
    const profile = s.profile ? `${s.profile.tier} ${s.profile.ability} | attend ${s.profile.attendance} | submit ${s.profile.submission} | ` : "";
    return `  ${s.key} | ${groupName.get(groupOf.get(s.id))} | ${profile}${s.pattern} | attended ${pct(attended, mine(items).length)}`
      + ` | handed in ${work.filter((r) => r.receivedAt).length}/${work.length} | exams sat ${exams.filter((r) => r.receivedAt).length}/${exams.length}`
      + ` | marks avg ${avg(totals)}% (early ${half(true)}%, late ${half(false)}%, low ${totals.length ? Math.min(...totals).toFixed(1) : "-"}%)`;
  });
}

// Reports a stored exam window against the current clock; the scenario itself is never changed.
function examWindowStatus(exam, now) {
  if (now < Date.parse(exam.opensAt)) return "not yet open";
  if (now < Date.parse(exam.closesAt)) return "open";
  return `window expired at ${exam.closesAt}`;
}

function summarize(scenario, validation, now) {
  const count = (list, predicate) => list.filter(predicate).length;
  const tally2 = (list, pick) => Object.entries(Object.groupBy(list, pick)).map(([k, items]) => `${k} ${items.length}`).join(", ");
  const tally = (pick) => tally2(scenario.students, pick);
  const maxOf = assessmentMaxima(scenario);
  const maxima = (list) => [...new Set(list.map((x) => maxOf.get(x.id)))].sort((a, b) => a - b).join("/");
  const { config } = scenario;
  return [
    "Dev academy dry-run (pure build, no database or network access)",
    `Recipe ${config.recipeVersion} | seed ${config.seed} | reference ${config.referenceDate} | ${config.timezone}`,
    `Academic year ${config.academicYear.startsOn} to ${config.academicYear.endsOn} | teaching weeks ${config.teachingWeeks.count} (${config.teachingWeeks.firstStartsOn} to ${config.teachingWeeks.lastEndsOn})`,
    `Students ${scenario.students.length} in ${scenario.groups.length} groups | staff ${count(scenario.staff, (s) => !s.placeholder)} generated + ${count(scenario.staff, (s) => s.placeholder)} real-owner placeholder`,
    `Sessions (ended) ${scenario.sessions.length} | roster entries ${scenario.roster.length} | attendance publications ${scenario.attendancePublications.length} (items ${scenario.attendancePublications.reduce((n, p) => n + p.items.length, 0)})`,
    `Assignments ${count(scenario.assignments, (a) => a.kind === "historical")} historical + ${count(scenario.assignments, (a) => a.kind === "current")} current | assignment results ${scenario.assignmentResults.length}`,
    `Assessment maxima: assignments ${maxima(scenario.assignments)} | exams ${maxima(scenario.exams)}`,
    ...(scenario.academy.subject ? [`Subject ${scenario.academy.subject} | packs: ${tally2([...scenario.assignments, ...scenario.exams], (x) => x.pack)}`] : []),
    `Exams ${count(scenario.exams, (e) => e.kind === "historical")} historical + ${count(scenario.exams, (e) => e.kind === "open")} open + ${count(scenario.exams, (e) => e.kind === "upcoming")} upcoming | exam results ${scenario.examResults.length}`,
    ...scenario.exams.filter((e) => e.kind !== "historical").map((e) => `${e.kind} exam: ${examWindowStatus(e, now)}`),
    ...scenario.exams.filter((e) => e.kind !== "historical" && e.parts).map((e) => `  ${e.kind}: ${e.title} | ${e.questions.length} questions | ${e.parts.map((p) => p.kind).join(" + ")}`),
    `Patterns: ${tally((s) => s.pattern)}`,
    ...(scenario.students[0].profile ? [`Tiers: ${tally((s) => s.profile.tier)}`] : []),
    ...(["edra-dev-v4", "edra-dev-v5", "edra-dev-v6", "edra-dev-v7", "edra-dev-v8", V9_RECIPE_VERSION].includes(config.recipeVersion) ? [
      `Enrollment months: ${tally2(scenario.placements, (p) => new Intl.DateTimeFormat("sv-SE", { timeZone: config.timezone, year: "numeric", month: "2-digit" }).format(new Date(p.enrolledAt)))}`,
      `Group sizes: ${scenario.groups.map((g) => `${g.name}: ${scenario.placements.filter((p) => p.groupId === g.id).length}`).join(", ")}`,
      `Attendance states: ${tally2(scenario.attendancePublications.flatMap((p) => p.items), (i) => i.status)}`,
      `Assignment states: ${tally2(scenario.assignmentResults, (r) => r.state)}`,
      `Exam states: ${tally2(scenario.examResults, (r) => r.state)}`,
    ] : []),
    ...(scenario.sessionContent ? curriculumLines(scenario) : []),
    ...(["edra-dev-v5", "edra-dev-v6", "edra-dev-v7", "edra-dev-v8", V9_RECIPE_VERSION].includes(config.recipeVersion) ? [
      `Choice answers: ${tally2([...scenario.assignmentResults, ...scenario.examResults].flatMap((r) => r.answers ?? []).filter((a) => !a.quality), (a) => a.choice === null ? "blank" : a.score > 0 ? "correct" : "incorrect")}`,
      `Assignment question answers: ${scenario.assignmentResults.reduce((n, r) => n + r.answers.length, 0)}`,
      `Online exam attempts: ${scenario.examResults.filter((r) => r.attempt).length} | answers: ${scenario.examResults.reduce((n, r) => n + (r.answers?.length ?? 0), 0)}`,
      `Online finalization: ${tally2(scenario.examResults.filter((r) => r.attempt), (r) => r.attempt.reason)}`,
      `Online written answers: ${tally2(scenario.examResults.flatMap((r) => r.answers ?? []).filter((a) => a.quality), (a) => a.quality)}`,
    ] : []),
    ...(scenario.v9 ? v9Lines(scenario.v9) : []),
    "Students (marks are % of each assessment's maximum):",
    ...studentLines(scenario),
    `Validation: ${validation.valid ? "passed" : "failed"} (${validation.errors.length} errors)`,
  ].join("\n");
}

// v8 diagnostics: the curriculum, taught sessions, replacements, access and learning activity, and named examples.
export function curriculumLines(scenario) {
  const lib = scenario.library;
  const tally = (list, pick) => Object.entries(Object.groupBy(list, pick)).map(([k, items]) => `${k} ${items.length}`).join(", ");
  const placement = new Map(scenario.placements.map((p) => [p.studentId, p]));
  const finished = new Set(lib.finishes.map((f) => `${f.studentId}:${f.unitId}`));
  const regular = (levelKey) => lib.units.filter((u) => u.levelKey === levelKey && !u.optionalReview && u.publishedAt);
  const onlineBacklog = scenario.students.filter((s) => placement.get(s.id).mode === "online-only")
    .map((s) => regular(placement.get(s.id).levelKey).filter((u) => !finished.has(`${s.id}:${u.id}`)).length);
  return [
    `Identity basis ${scenario.config.identityRecipe} | sections ${lib.sections.length} | lessons ${tally(lib.units, (u) => u.state)} | revision lessons ${lib.units.filter((u) => u.type === "revision").length}`,
    `Assignments by audience: ${tally(scenario.assignments, (a) => a.audience ?? "groups")} | lesson attachments ${lib.units.reduce((n, u) => n + u.items.filter((i) => i.kind === "assessment").length, 0)}`,
    `Taught sessions ${scenario.sessionContent.length} | replacements ${scenario.replacements.length} (${tally(scenario.replacements, (r) => r.status)})`,
    `Access grants: ${tally(lib.grants, (g) => (g.revokedAt ? `${g.kind} revoked` : g.kind))} | attendance outcomes ${tally(lib.outcomes, (o) => o.outcome)}`,
    `Learning activity: video progress ${lib.progress.length} | playback sessions ${lib.opens.length} | first finishes ${lib.finishes.length}`,
    `Online-only backlog (regular lessons not finished): ${tally(onlineBacklog, (n) => n)}`,
    "Named examples:",
    ...(scenario.examples ?? []).map((e) => `  ${e.role} ${e.studentKey} (${e.accountKey}, ${e.mode}) | watched ${e.watched} | partial ${e.partial} | backlog ${e.backlog} | replacements ${e.replacements.length}`),
  ];
}

function v9Lines(v9) {
  const c = v9.counts;
  const h = v9.metadata.horizon;
  return [
    `V9 fixture ${v9.fixtureKey} | horizon ${h.referenceDate} (${h.source}, history through ${h.historyThroughDate}) | text ${v9.metadata.textProvenance.mode}${v9.metadata.textProvenance.model ? ` (${v9.metadata.textProvenance.model})` : ""}`,
    `V9 domains: shared students ${c.sharedStudents} | grants ${c.accessGrants} + extensions ${c.selfServeExtensions} + parent links ${c.parentReportLinks} | announcements ${c.announcements} + notifications ${c.notifications}`,
    `V9 domains (cont.): concerns ${c.concerns} (${c.concernMessages} messages) | QB questions ${c.questionBankQuestions} + online exams ${c.onlineExams} | coupons ${c.coupons} (${c.couponRedemptions} redeemed) | suspensions ${c.suspensionEvents} + notes ${c.academicNotes} | staff invites ${c.staffInvitations}`,
    `V9 planHash ${v9.metadata.planHash} | invocation ${v9.metadata.invocationId} | external delivery suppressed: ${v9.metadata.externalDeliverySuppressed}`,
  ];
}

function dryRun(options) {
  try {
    const fixture = options.fixture ? JSON.parse(readFileSync(resolve(options.fixture), "utf8")) : undefined;
    const textPayload = options.text ? JSON.parse(readFileSync(resolve(options.text), "utf8")) : undefined;
    const recipeVersion = options.recipe ?? DEFAULTS.recipeVersion;
    const scenario = buildScenario({
      ...scenarioInputs(options, recipeVersion),
      ...(options.identity && { identity: options.identity }),
      ...(fixture && { fixture }),
      ...(textPayload && { textPayload }),
      ...(recipeVersion === V9_RECIPE_VERSION && { horizonSource: options.referenceDateExplicit ? "explicit" : "execution_clock" }),
    });
    const validation = validateScenario(scenario);
    console.log(summarize(scenario, validation, Date.now()));
    if (options.out) {
      mkdirSync(dirname(options.out), { recursive: true });
      writeFileSync(options.out, `${JSON.stringify(scenario, null, 2)}\n`);
      console.log(`Wrote ${relative(process.cwd(), options.out)}`);
    }
    return validation.valid ? 0 : 1;
  } catch (error) {
    console.error(`dry-run failed: ${error.message}`);
    return 1;
  }
}

/** Process environment overlaid by the env file (--env, else ./.env.local when present). */
function loadEnv(envFile) {
  const path = envFile ? resolve(envFile) : resolve(process.cwd(), ".env.local");
  if (!existsSync(path)) {
    if (envFile) throw new UsageError(`--env not found: ${envFile}`);
    return { ...process.env };
  }
  return { ...process.env, ...parseEnv(readFileSync(path, "utf8")) };
}

const scenarioInputs = (options, recipeVersion) => ({
  recipeVersion,
  referenceDate: recipeVersion === V9_RECIPE_VERSION && !options.referenceDateExplicit ? null : options.referenceDate,
  seed: options.seed,
  students: options.students,
});
const registeredRun = async (runSql, runId) => (await runSql(runRowSql(runId)))[0]?.result ?? null;

// An existing run is rebuilt with the recipe it was registered with unless --recipe says otherwise.
export function buildChecked(options, run) {
  const recipe = options.recipe ?? run?.recipe_version ?? DEFAULTS.recipeVersion;
  // A refreshed run keeps the people of its identity basis.
  const identity = ["edra-dev-v8", V9_RECIPE_VERSION].includes(recipe) && run?.identity_recipe
    ? { identity: run.identity_recipe, students: options.students ?? run.student_count } : {};
  const scenario = buildScenario({ ...scenarioInputs(options, recipe), ...identity });
  const validation = validateScenario(scenario);
  if (!validation.valid) throw new Error(`scenario is invalid (${validation.errors.length} errors)`);
  return scenario;
}

function printCounts(counts) {
  for (const [name, value] of Object.entries(counts ?? {})) console.log(`  ${name} ${value}`);
}

function printRun(runId, report, env, slug) {
  console.log(`Run ${runId} state ready`);
  console.log(`Academy ${report.academy_id}`);
  const appOrigin = env.VITE_EDRA_APP_ORIGIN ?? env.NEXT_PUBLIC_EDRA_APP_ORIGIN;
  const learnOrigin = env.VITE_EDRA_LEARN_ORIGIN ?? env.NEXT_PUBLIC_EDRA_LEARN_ORIGIN;
  if (appOrigin) console.log(`Staff URL ${appOrigin}/${slug}`);
  if (learnOrigin) console.log(`Student URL ${learnOrigin}/${slug}`);
  printCounts(report.counts);
}

async function create(options, env, target, runSql) {
  const scenario = buildChecked(options, await registeredRun(runSql, options.run));
  console.log(`Recipe ${scenario.config.recipeVersion}`);
  const key = loadKey(env);
  const slug = options.slug ?? `edra-dev-${options.run.slice(0, 8)}`;
  // The name is cosmetic: the registered scenario hash stays that of the unnamed scenario.
  const loaded = options.academyName ? { ...scenario, academy: { ...scenario.academy, name: options.academyName } } : scenario;
  const result = await createRun({
    target, runSql, key, runId: options.run, developerId: options.developer, scenario: loaded, hash: scenarioHash(scenario), slug,
    ...repositoryMigrations(MIGRATIONS),
    lockToken: randomUUID(),
    probe: (account) => probeDeliveryGuard(target, env.SEND_SMS_HOOK_SECRET, account),
  });
  printRun(options.run, result.report, env, slug);
  return 0;
}

async function inspect(options, runSql) {
  const { run, counts } = await inspectRun({ runSql, runId: options.run });
  if (!run) {
    console.error("inspect failed: run is not registered");
    return 1;
  }
  console.log(`Run ${options.run} state ${run.state}`);
  console.log(`Academy ${run.academy_id ?? "none"}`);
  console.log(`Error stage ${run.error_stage ?? "none"}`);
  console.log(`Ready at ${run.ready_at ?? "none"}`);
  printCounts(counts);
  return 0;
}

async function verify(options, runSql) {
  const row = await registeredRun(runSql, options.run);
  const { codeCampRunId, codeCampId, restoreCodeCampRoster } = await import("./code-camp-roster.mjs");
  const converted = row?.id === codeCampRunId && row.academy_id === codeCampId && row.recipe_version === V9_RECIPE_VERSION;
  const scenario = buildChecked(converted && !options.referenceDateExplicit
    ? { ...options, referenceDate: row.reference_date, referenceDateExplicit: true } : options, row);
  if (converted) await restoreCodeCampRoster(runSql, scenario);
  console.log(`Recipe ${scenario.config.recipeVersion}`);
  const result = await verifyRun({ runSql, runId: options.run, scenario }, options.mode);
  // A registered run must have been created from exactly these scenario inputs.
  const mismatch = row && row.scenario_hash !== scenarioHash(scenario);
  const problems = mismatch ? [...result.problems, "scenario inputs differ from the registered run"] : result.problems;
  // Named v8 students against the staff Progress and Online activity reads, where those are installed.
  const examples = await verifyExamples({ runSql, runId: options.run, scenario });
  if (scenario.examples) console.log(`Progress examples: ${examples.installed ? (examples.problems.length ? "failed" : "passed") : "skipped (staff progress reads are not installed)"}`);
  for (const problem of examples.problems) problems.push(problem);
  const ok = result.ok && !mismatch && examples.problems.length === 0;
  console.log(`Verification (${options.mode}): ${ok ? "passed" : "failed"}`);
  for (const problem of problems) console.log(`  - ${problem}`);
  printCounts(result.report?.counts);
  printExamples(scenario, examples.rows);
  return ok ? 0 : 1;
}

// Named students for hand testing; the staff page is /app/<slug>/students/<record id>.
function printExamples(scenario, rows = [], slug = "<slug>") {
  if (!scenario.examples) return;
  console.log("Named examples:");
  for (const e of scenario.examples) {
    const record = rows.find((r) => r.accountKey === e.accountKey)?.recordId;
    console.log(`  ${e.role} ${e.studentKey} account ${e.accountKey} | ${record ? `/app/${slug}/students/${record}` : "record: dev_accounts.annual_student_record_id"} | watched ${e.watched} | backlog ${e.backlog}`);
  }
}

async function refresh(options, runSql) {
  const plan = await planRefresh({
    runSql, projectRef: options.project, slug: options.slug, recipe: options.recipe ?? REFRESH_RECIPES[0], referenceDate: options.referenceDate,
    discardExternal: options.discardExternal ?? [], discardStudentLinks: options.discardStudentLinks ?? [],
    ...repositoryMigrations(MIGRATIONS),
  });
  console.log(`Refresh ${options.apply ? "apply" : "dry-run"} for academy slug ${options.slug} in project ${options.project}`);
  if (plan.run) {
    console.log(`Run ${plan.run.id} state ${plan.run.state} | academy ${plan.run.academy_id} "${plan.run.academy_name}"`);
    console.log(`Registered: recipe ${plan.run.recipe_version} | identity basis ${plan.run.identity_recipe ?? plan.run.recipe_version} | seed ${plan.run.seed} | reference ${plan.run.reference_date} | students ${plan.run.student_count}`);
    console.log(`Registered scenario hash ${plan.run.scenario_hash}`);
  }
  if (plan.scenario) {
    console.log(`Target:     recipe ${plan.scenario.config.recipeVersion} | identity basis ${plan.scenario.config.identityRecipe} | reference ${plan.scenario.config.referenceDate} | students ${plan.scenario.students.length}`);
    console.log(`Target scenario hash ${plan.hash}`);
    console.log(`Schema: lesson finishes ${plan.preflight.finishes ? "installed (loaded)" : "absent (skipped)"} | staff progress reads ${plan.preflight.progress_reads ? "installed" : "absent"}`);
  }
  if (plan.refusals.length) {
    console.log("Refusals:");
    for (const reason of plan.refusals) console.log(`  - ${reason}`);
    return 1;
  }
  if (plan.current) {
    console.log("The run already has the target scenario; nothing to do.");
    return 0;
  }
  if (!options.apply) {
    const before = await currentCounts(runSql, plan.run.id);
    const after = expectedCounts(plan.scenario);
    console.log("Counts (current -> after refresh):");
    for (const name of Object.keys(after)) console.log(`  ${name} ${before?.[name] ?? "-"} -> ${after[name]}`);
    for (const line of curriculumLines(plan.scenario)) console.log(line);
    console.log(`Student records kept by account: ${Object.keys(plan.records).length} of ${plan.scenario.students.length} (IDs and staff student URLs unchanged)`);
    for (const e of plan.scenario.examples ?? []) console.log(`  ${e.role} ${e.accountKey} record ${plan.records[e.accountKey] ?? "(new)"}`);
    const g = plan.guard;
    console.log("Replaced with the history (not recoverable after apply):");
    console.log(`  - all teaching history of the academy, including manual test activity and anything done in ${g.previews} recorded developer preview(s) (the preview log itself stays)`);
    console.log(`  - ${g.unregistered_records} of ${g.records} current student record(s) are not linked to a registered account: they are removed, and their IDs and staff URLs stop working`);
    console.log(`  - labels and lesson types return to the defaults; the question bank is empty and no uploaded or provider media exists`);
    for (const x of g.external_media) console.log(`  - external YouTube reference ${x.id} "${x.name}" (video ${x.youtube_id}) on lesson "${x.lesson ?? "?"}": discarded as named by --discard-external; the YouTube video itself is not touched`);
    for (const x of g.foreign_students ?? []) console.log(`  - real account ${x.user_id} "${x.name ?? "?"}" linked as a student: its academy profile ${x.profile_id} and ${x.records} record(s) are removed as named by --discard-student-link; the Auth user, global profile and other academies are kept`);
    console.log(`Developer membership kept: ${g.developer_role ?? "none (added as Instructor)"}${g.developer_suspended ? ", suspended" : ""}`);
    console.log("Refusals: none");
    const discard = (plan.discardExternal.length ? ` --discard-external ${plan.discardExternal.join(",")}` : "")
      + (plan.discardStudentLinks.length ? ` --discard-student-link ${plan.discardStudentLinks.join(",")}` : "");
    console.log(`Apply with: npm run dev:academy -- refresh --project ${options.project} --slug ${options.slug} --reference-date ${options.referenceDate} --apply --expect-hash ${plan.run.scenario_hash}${discard}`);
    return 0;
  }
  const result = await applyRefresh({ runSql, plan, expectHash: options.expectHash, projectRef: options.project });
  console.log(result.status === "current" ? "The run already has the target scenario; nothing to do." : `Refreshed run ${plan.run.id} to ${plan.hash}.`);
  const report = await verifyRun({ runSql, runId: plan.run.id, scenario: plan.scenario }, "baseline");
  const examples = await verifyExamples({ runSql, runId: plan.run.id, scenario: plan.scenario });
  // Identity continuity: every student that had a record keeps the same record ID (and so the same staff URL).
  const changed = recordChanges(plan.records, (await runSql(studentRecordsSql(plan.run.id)))[0]?.result ?? {});
  const problems = [...report.problems, ...examples.problems, ...changed.map((key) => `${key} changed its annual record ID`)];
  console.log(`Student record continuity: ${Object.keys(plan.records).length - changed.length} of ${Object.keys(plan.records).length} unchanged`);
  console.log(`Baseline verification: ${problems.length ? "failed" : "passed"} | progress examples ${examples.installed ? (examples.problems.length ? "failed" : "passed") : "skipped"}`);
  for (const problem of problems) console.log(`  - ${problem}`);
  printExamples(plan.scenario, examples.rows ?? Object.entries(plan.records).map(([accountKey, recordId]) => ({ accountKey, recordId })), plan.run.academy_slug);
  return problems.length ? 1 : 0;
}

async function reset(options, runSql) {
  const { report, refusals, hash } = await resetDryRun({ runSql, runId: options.run, projectRef: options.project });
  const academy = report.academy ? `${report.academy.id} ${report.academy.slug}` : "none";
  console.log(`Reset dry-run (read-only) for run ${options.run}`);
  console.log(`Project ${options.project} | academy ${academy} | state ${report.run?.state ?? "none"} | schema ${report.schema_version ?? "none"}`);
  console.log("Scoped tables:");
  for (const t of report.scoped_tables) if (t.rows > 0) console.log(`  ${t.table} ${t.rows}`);
  console.log("Child tables:");
  for (const t of report.child_tables) if (t.rows !== 0) console.log(`  ${t.table}.${t.column} -> ${t.references} ${t.rows ?? "needs review"}`);
  console.log("Generated-user tables:");
  for (const t of report.user_tables) if (t.rows > 0) console.log(`  ${t.table} ${t.rows}`);
  console.log(`Accounts ${report.accounts.length} (masked):`);
  for (const a of report.accounts) console.log(`  ${a.logical_id} ${a.kind} ${a.phone} ${a.state}`);
  console.log(`Active controls ${report.active_controls ?? 0}`);
  if (refusals.length === 0) {
    console.log("Refusals: none");
  } else {
    console.log("Refusals:");
    for (const reason of refusals) console.log(`  - ${reason}`);
  }
  console.log(`Impact hash ${hash}`);
  return refusals.length === 0 ? 0 : 1;
}

async function cloud(action, options) {
  try {
    const env = loadEnv(options.envFile);
    const target = resolveTarget(options.project, env);
    const runSql = createSqlRunner(options.project, { token: managementToken(env) });
    if (action === "create") return await create(options, env, target, runSql);
    if (action === "inspect") return await inspect(options, runSql);
    if (action === "reset") return await reset(options, runSql);
    if (action === "refresh") return await refresh(options, runSql);
    return await verify(options, runSql);
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(error.message);
      return 2;
    }
    console.error(`${action} failed: ${error.message}`);
    return 1;
  }
}

export async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    console.error(`${error.message}\n${USAGE}`);
    return 2;
  }
  const { action, options } = parsed;
  if (action === "fixture") return runV9Cli(options.args);
  // Destructive reset stays disabled: refused before any environment, target or network access.
  if (action === "reset" && !options.dryRun) {
    console.error(RESET_REFUSAL);
    return 2;
  }
  return action === "dry-run" ? dryRun(options) : cloud(action, options);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
