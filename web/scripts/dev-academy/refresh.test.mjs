import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseArgs } from "./cli.mjs";
import { exampleProblems, runId as rid } from "./examples.mjs";
import {
  applyRefresh, lockReadySql, planRefresh, recordChanges, refreshScenario, refreshSql, releaseSql, runBySlugSql,
} from "./refresh.mjs";
import { scenarioAccounts, scenarioHash } from "./registry.mjs";
import { buildScenario } from "./scenario.mjs";

const PROJECT = "abcdefghijklmnopqrst";
const RUN = "11111111-1111-4111-8111-111111111111";
const OLD_HASH = "a".repeat(64);
const run = {
  id: RUN, project_ref: PROJECT, state: "ready", recipe_version: "edra-dev-v7", identity_recipe: null, seed: "edra-20-v1",
  reference_date: "2026-11-27", student_count: 309, scenario_hash: OLD_HASH, academy_id: "22222222-2222-4222-8222-222222222222",
  academy_slug: "code", academy_name: "Code", locked: false,
};
const plan0 = refreshScenario(run, { referenceDate: "2026-12-07" });

// A fake Management API: answers by statement, records every query.
function fakeSql({ runs = [run], identity = {}, impact = {}, guard = {}, lock = true, apply = "ok", after = null, confirm = "ok" } = {}) {
  const queries = [];
  const accounts = scenarioAccounts(plan0, RUN);
  const runSql = async (sql) => {
    queries.push(sql);
    if (sql.includes("'refresh_registry'")) return [{ result: { registry: true, refresh_registry: true, migrations: [], finishes: false, progress_reads: false } }];
    if (sql.includes("join edra_private.dev_runs r on r.academy_id = a.id")) return [{ result: runs }];
    if (sql.includes("'bank_questions'")) return [{ result: { bank_questions: 0, bank_collections: 0, bank_memberships: 0, bank_labels: 0, owned_media: 0, external_media: [], developer_role: "instructor", developer_suspended: false, previews: 2, records: 300, unregistered_records: 0, ...guard } }];
    if (sql.includes("'scoped_tables'")) return [{ result: { run: { id: RUN, state: "ready", project_ref: PROJECT, academy_id: run.academy_id }, child_tables: [], ...impact } }];
    if (sql.includes("'mismatched'")) return [{ result: { registered: accounts.length, expected: accounts.length, mismatched: [], parents_unreserved: 0, open_year: 2026, years: 1, records: { "account:student:01": "33333333-3333-4333-8333-333333333333" }, ...identity } }];
    if (sql.startsWith("update edra_private.dev_runs set lock_token")) return lock ? [{ result: { locked: true } }] : [];
    if (sql.includes("cleared as (\n  delete") || sql.startsWith("with gate")) return [{ result: { locked: true, cleared: 0 } }];
    if (sql.startsWith("insert into edra_private.dev_load_parts")) return [{ result: { seq: 0 } }];
    if (sql.startsWith("begin;")) { if (apply === "ok") return [{ result: { refreshed: true } }]; throw new Error(apply); }
    if (sql.startsWith("select to_jsonb(r) - 'lock_token'")) {
      if (sql.includes("for update") && confirm !== "ok") throw new Error(confirm);
      return [{ result: after }];
    }
    if (sql.startsWith("with cleared")) return [{ result: { released: true } }];
    throw new Error(`unexpected SQL: ${sql.slice(0, 80)}`);
  };
  return { runSql, queries };
}
const planWith = (options = {}, discardExternal, discardStudentLinks) => planRefresh({ runSql: fakeSql(options).runSql, projectRef: PROJECT, slug: "code", referenceDate: "2026-12-07", migrationFiles: [], discardExternal, discardStudentLinks });

describe("refresh command line", () => {
  const base = ["refresh", "--project", PROJECT, "--slug", "code", "--reference-date", "2026-12-07"];
  it("needs exactly one of dry-run or apply, and apply needs the expected hash", () => {
    assert.equal(parseArgs([...base, "--dry-run"]).options.dryRun, true);
    assert.equal(parseArgs([...base, "--apply", "--expect-hash", OLD_HASH]).options.expectHash, OLD_HASH);
    assert.throws(() => parseArgs(base), /exactly one/);
    assert.throws(() => parseArgs([...base, "--dry-run", "--apply"]), /exactly one/);
    assert.throws(() => parseArgs([...base, "--apply"]), /--expect-hash/);
    assert.throws(() => parseArgs([...base, "--dry-run", "--expect-hash", OLD_HASH]), /--expect-hash/);
    assert.throws(() => parseArgs([...base, "--dry-run", "--recipe", "edra-dev-v7"]), /supports --recipe edra-dev-v8/);
    assert.throws(() => parseArgs(["refresh", "--project", PROJECT, "--slug", "code", "--dry-run"]), /--reference-date is required/);
    assert.throws(() => parseArgs([...base, "--dry-run", "--seed", "x"]), /not valid for refresh/);
  });
  it("accepts an identity basis only for a v8 dry-run", () => {
    assert.equal(parseArgs(["dry-run", "--recipe", "edra-dev-v8", "--identity", "edra-dev-v7"]).options.identity, "edra-dev-v7");
    assert.throws(() => parseArgs(["dry-run", "--recipe", "edra-dev-v7", "--identity", "edra-dev-v7"]), /needs --recipe edra-dev-v8/);
    assert.throws(() => parseArgs(["dry-run", "--recipe", "edra-dev-v8", "--identity", "edra-dev-v3"]), /--identity must be/);
  });
});

describe("refresh plan", () => {
  it("keeps the run's seed and people, and targets v8", () => {
    assert.equal(plan0.config.recipeVersion, "edra-dev-v8");
    assert.equal(plan0.config.identityRecipe, "edra-dev-v7");
    assert.equal(plan0.config.seed, run.seed);
    const v7 = buildScenario({ recipeVersion: "edra-dev-v7", referenceDate: "2026-11-27" });
    assert.deepEqual(plan0.students.map((s) => s.phone), v7.students.map((s) => s.phone));
    assert.throws(() => refreshScenario({ ...run, recipe_version: "edra-dev-v3", student_count: 20 }, { referenceDate: "2026-12-07" }), /keeps people only/);
    assert.equal(refreshScenario({ ...run, recipe_version: "edra-dev-v8", identity_recipe: "edra-dev-v7" }, { referenceDate: "2026-12-07" }).config.identityRecipe, "edra-dev-v7");
  });

  it("plans a refresh with no refusals for a clean ready run", async () => {
    const plan = await planWith();
    assert.deepEqual(plan.refusals, []);
    assert.equal(plan.hash, scenarioHash(plan0));
    assert.equal(plan.current, false);
  });

  it("refuses unknown slugs, foreign data, active previews, a held lock, other people and another year", async () => {
    assert.match((await planWith({ runs: [] })).refusals.join(), /no registered synthetic academy has slug code/);
    assert.match((await planWith({ impact: { foreign_staff: 1, active_controls: 1 } })).refusals.join(), /unexpected real staff.*preview controls are active/);
    assert.match((await planWith({ runs: [{ ...run, locked: true }] })).refusals.join(), /holds the run lock/);
    assert.match((await planWith({ runs: [{ ...run, state: "failed" }] })).refusals.join(), /not ready/);
    assert.match((await planWith({ identity: { mismatched: ["account:student:07"] } })).refusals.join(), /differ from the scenario people/);
    assert.match((await planWith({ identity: { open_year: 2025 } })).refusals.join(), /year/);
  });

  it("discards an external YouTube reference only when exactly those references are named", async () => {
    const yt = "44444444-4444-4444-8444-444444444444";
    const guard = { external_media: [{ id: yt, name: "Conditions", youtube_id: "aaaaaaaaaaa", lesson: "Conditions: practice" }] };
    assert.match((await planWith({ guard })).refusals.join(), new RegExp(`--discard-external ${yt}`));
    const named = await planWith({ guard }, [yt]);
    assert.deepEqual(named.refusals, []);
    assert.deepEqual(named.discardExternal, [yt]);
    assert.match((await planWith({}, [yt])).refusals.join(), /not an external YouTube reference/);
    assert.match((await planWith({ guard: { ...guard, owned_media: 1 } }, [yt])).refusals.join(), /provider-managed/);
    assert.deepEqual(parseArgs(["refresh", "--project", PROJECT, "--slug", "code", "--reference-date", "2026-12-07", "--dry-run", "--discard-external", yt]).options.discardExternal, [yt]);
    assert.throws(() => parseArgs(["refresh", "--project", PROJECT, "--slug", "code", "--reference-date", "2026-12-07", "--dry-run", "--discard-external", `${yt},${yt}`]), /distinct/);
  });

  it("drops a real student link only when exactly those accounts are named, never a generated one", async () => {
    const user = "55555555-5555-4555-8555-555555555555";
    const link = { user_id: user, profile_id: "66666666-6666-4666-8666-666666666666", name: "The Student", records: 1, generated: false };
    const impact = { foreign_student_links: 1 };
    assert.match((await planWith({ impact, guard: { foreign_students: [link] } })).refusals.join(), new RegExp(`--discard-student-link ${user}`));
    const named = await planWith({ impact, guard: { foreign_students: [link] } }, [], [user]);
    assert.deepEqual(named.refusals, []);
    assert.deepEqual(named.discardStudentLinks, [user]);
    assert.match((await planWith({}, [], [user])).refusals.join(), /not a real account linked as a student/);
    assert.match((await planWith({ impact, guard: { foreign_students: [{ ...link, generated: true }] } }, [], [user])).refusals.join(), /generated account/);
    assert.deepEqual(parseArgs(["refresh", "--project", PROJECT, "--slug", "code", "--reference-date", "2026-12-07", "--dry-run", "--discard-student-link", user]).options.discardStudentLinks, [user]);
    assert.throws(() => parseArgs(["refresh", "--project", PROJECT, "--slug", "code", "--reference-date", "2026-12-07", "--dry-run", "--discard-student-link", "x"]), /user UUIDs/);
  });

  it("refuses a non-empty question bank, uploaded media and a developer Owner", async () => {
    assert.match((await planWith({ guard: { bank_questions: 2, bank_labels: 1 } })).refusals.join(), /question bank is not empty \(questions 2, labels 1\)/);
    assert.match((await planWith({ guard: { bank_collections: 1 } })).refusals.join(), /question bank is not empty \(collections 1\)/);
    assert.match((await planWith({ guard: { owned_media: 3 } })).refusals.join(), /3 uploaded or provider-managed media/);
    assert.match((await planWith({ guard: { developer_role: "owner" } })).refusals.join(), /developer owns this academy/);
    assert.deepEqual((await planWith({ guard: { developer_role: "admin", developer_suspended: true } })).refusals, []);
  });

  it("allows refreshing a primary run whose students are legitimately shared, while refusing a secondary run with shared accounts", async () => {
    assert.deepEqual(
      (await planWith({ impact: { outside_student_profiles: 1, shared_student_dependents: 1 }, guard: { shared_accounts: 0, outside_unregistered_student_profiles: 0 } })).refusals,
      [],
    );
    assert.match(
      (await planWith({ impact: { outside_student_profiles: 1 }, guard: { shared_accounts: 0, outside_unregistered_student_profiles: 1 } })).refusals.join(),
      /generated students participate in other academies/,
    );
    assert.match(
      (await planWith({ guard: { shared_accounts: 1, outside_unregistered_student_profiles: 0 } })).refusals.join(),
      /1 shared synthetic student account\(s\) are linked/,
    );
  });

  it("recognizes a run that already has the target scenario", async () => {
    const plan = await planWith({ runs: [{ ...run, scenario_hash: scenarioHash(plan0) }] });
    assert.equal(plan.current, true);
  });
});

describe("refresh apply", () => {
  const apply = async (options, overrides = {}) => {
    const fake = fakeSql(options);
    const plan = await planRefresh({ runSql: fake.runSql, projectRef: PROJECT, slug: "code", referenceDate: "2026-12-07", migrationFiles: [] });
    const result = await applyRefresh({ runSql: fake.runSql, plan, expectHash: OLD_HASH, projectRef: PROJECT, log: () => {}, ...overrides })
      .then((r) => r, (e) => e);
    return { result, queries: fake.queries, plan };
  };

  it("locks, stages and commits one transaction", async () => {
    const { result, queries, plan } = await apply({ after: { ...run, scenario_hash: scenarioHash(plan0) } });
    assert.equal(result.status, "refreshed");
    const tx = queries.find((q) => q.startsWith("begin;"));
    assert.equal(queries.filter((q) => q.startsWith("begin;")).length, 1);
    assert.ok(tx.indexOf("dev-academy: the registered scenario changed") > 0 && tx.indexOf("refresh_report") > tx.indexOf("pg_temp.fx"));
    assert.ok(tx.trimEnd().endsWith("as result;") && tx.includes("commit;"));
    assert.equal(plan.hash, scenarioHash(plan0));
  });

  it("is a no-op when already applied and refuses a stale expected hash or a taken lock", async () => {
    assert.equal((await apply({ runs: [{ ...run, scenario_hash: scenarioHash(plan0) }] })).result.status, "current");
    assert.match((await apply({}, { expectHash: "b".repeat(64) })).result.message, /--expect-hash differs/);
    const locked = await apply({ lock: false });
    assert.match(locked.result.message, /could not be locked/);
    assert.ok(!locked.queries.some((q) => q.startsWith("begin;")));
  });

  it("reports an unchanged dataset and releases the lock when the transaction fails", async () => {
    const { result, queries } = await apply({ apply: "SQL failed (HTTP 400): dev-academy: a session starter is not a generated staff account", after: run });
    assert.match(result.message, /previous dataset is unchanged/);
    assert.ok(queries.some((q) => q.startsWith("with cleared")));
  });

  it("keeps the lock and reports an unknown outcome when the confirmation cannot be read", async () => {
    const { result, queries } = await apply({ apply: "The operation was aborted due to timeout", confirm: "fetch failed" });
    assert.match(result.message, /outcome unknown until confirmed/);
    assert.ok(!queries.some((q) => q.startsWith("with cleared")));
  });

  it("confirms under the run row lock before reporting an unchanged dataset", async () => {
    const { queries } = await apply({ apply: "SQL failed (HTTP 504): gateway timeout", after: run });
    const confirm = queries.find((q) => q.startsWith("select to_jsonb(r) - 'lock_token'"));
    assert.match(confirm, /for update;$/);
    assert.ok(queries.indexOf(confirm) < queries.findIndex((q) => q.startsWith("with cleared")));
  });

  it("treats a lost response as success when the registry has the new scenario", async () => {
    const { result, queries } = await apply({ apply: "This operation was aborted", after: { ...run, scenario_hash: scenarioHash(plan0) } });
    assert.equal(result.status, "refreshed");
    assert.ok(!queries.some((q) => q.startsWith("with cleared")));
  });
});

describe("refresh SQL", () => {
  it("validates identifiers and confines writes to the run and its lock", () => {
    assert.throws(() => lockReadySql("not-a-uuid", RUN, OLD_HASH), /UUID/);
    assert.match(lockReadySql(RUN, RUN, OLD_HASH), /state = 'ready' and scenario_hash = .*and \(lock_token is null or lock_expires_at <= now\(\)\)/s);
    assert.match(lockReadySql(RUN, RUN, OLD_HASH), /dev_controls c where c.run_id = '11111111-1111-4111-8111-111111111111' and c.ended_at is null/);
    assert.match(releaseSql(RUN, RUN), /where id = '11111111-1111-4111-8111-111111111111' and lock_token = /);
    assert.match(runBySlugSql(PROJECT, "code'; drop table x; --"), /\$edra_[0-9a-f]{16}\$code'; drop table x; --\$edra_/);
    const sql = refreshSql({ runId: RUN, lockToken: RUN, refreshId: RUN, hash: scenarioHash(plan0), scenario: plan0 }, 2);
    assert.ok(sql.indexOf("session_replication_role = replica") < sql.indexOf("session_replication_role = origin"));
    assert.match(sql, /c\.oid <> 'public\.academic_years'::regclass/);
    assert.match(sql, /c\.relname like 'dev\\_%'/);
    // The server deadline ends the transaction before the client's timeout; the run row is locked first.
    assert.ok(sql.indexOf("statement_timeout = '540s'") < sql.indexOf("for update;") && sql.indexOf("for update;") < sql.indexOf("pg_temp.fx"));
    assert.ok(sql.indexOf("refresh_deadline')::timestamptz") < sql.lastIndexOf("commit;"));
    assert.ok(sql.indexOf("question bank of this academy is not empty") < sql.indexOf("session_replication_role = replica"));
    assert.ok(sql.indexOf("fx_developer_membership d") > sql.indexOf("session_replication_role = origin"));
  });

  it("detects record ID changes between registered snapshots", () => {
    assert.deepEqual(recordChanges({ a: "1", b: "2" }, { a: "1", b: "3" }), ["b"]);
    assert.deepEqual(recordChanges({ a: "1" }, { a: "1", c: "4" }), []);
  });
});

describe("progress examples", () => {
  const example = plan0.examples[0];
  const student = plan0.students.find((s) => s.key === example.studentKey);
  const level = plan0.placements.find((p) => p.studentId === student.id).levelKey;
  const regular = plan0.library.units.filter((u) => u.levelKey === level && !u.optionalReview && u.publishedAt && ["published", "published_edited"].includes(u.state));
  const finished = new Map(example.finishes.map((f) => [f.lessonKey, f.finishedAt]));
  const projection = () => ({
    accountKey: example.accountKey,
    progress: [{ lessons: regular.map((u) => ({ id: rid(RUN, u.id), viewing: { status: finished.has(u.key) ? "watched" : "none", finishedAt: finished.get(u.key) ?? null }, attendance: [] })) }],
    activity: { backlog: { total: example.backlog }, lessons: regular.map((u) => ({ id: rid(RUN, u.id) })) },
  });

  it("accepts projections that match the scenario", () => {
    const rows = plan0.examples.map((e) => (e === example ? projection() : null)).filter(Boolean);
    assert.deepEqual(exampleProblems({ ...plan0, examples: [example] }, RUN, rows), []);
  });

  it("reports a moved finish, a wrong backlog and a missing student", () => {
    const row = projection();
    const moved = row.progress[0].lessons.find((l) => l.viewing.status === "watched");
    moved.viewing.finishedAt = "2020-01-01T00:00:00.000Z";
    row.activity.backlog.total += 1;
    const problems = exampleProblems({ ...plan0, examples: [example] }, RUN, [row]);
    assert.ok(problems.some((p) => p.includes("finished at 2020")) && problems.some((p) => p.includes("backlog")));
    assert.match(exampleProblems({ ...plan0, examples: [example] }, RUN, []).join(), /no projection/);
  });
});
