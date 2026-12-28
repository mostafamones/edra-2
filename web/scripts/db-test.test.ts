import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Command-safety checks for scripts/db-test.sh and supabase/tests/concurrency.sh. psql, docker and
// supabase are fakes on PATH that log their calls, so no database or local stack is needed.
const web = join(__dirname, "..");
const runner = join(web, "scripts/db-test.sh");
const concurrency = join(web, "supabase/tests/concurrency.sh");

const fakePsql = readFileSync(join(web, "scripts/fixtures/fake-psql.sh"), "utf8");
const fakeTool = (name: string) => `#!/usr/bin/env bash\necho "${name} $*" >>"$FAKE_LOG"\n`;

let dir: string;
let log: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "db-test-"));
  log = join(dir, "calls.log");
  writeFileSync(log, "");
  for (const [name, body] of [
    ["psql", fakePsql],
    ["docker", fakeTool("docker")],
    ["supabase", fakeTool("supabase")],
  ]) {
    writeFileSync(join(dir, name), body);
    chmodSync(join(dir, name), 0o755);
  }
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const target = "postgresql://postgres:s3cr%40t-pw@127.0.0.1:54322/postgres";
const marker = "edra-db-check-123-2-abcd";

function run(script: string, args: string[], env: Record<string, string | undefined> = {}) {
  const base: Record<string, string | undefined> = {
    PATH: `${dir}:${process.env.PATH}`,
    HOME: dir,
    FAKE_LOG: log,
    FAKE_MARKER: marker,
    GITHUB_ACTIONS: "true",
    RUNNER_ENVIRONMENT: "github-hosted",
    NEXT_PUBLIC_SUPABASE_URL: "https://appprojectref.supabase.co",
    EDRA_DB_TEST_URL: target,
    EDRA_DB_TEST_TARGET: marker,
  };
  const merged = { ...base, ...env };
  const result = spawnSync("bash", [script, ...args], {
    cwd: web,
    encoding: "utf8",
    env: Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined)) as NodeJS.ProcessEnv,
    timeout: 60_000,
  });
  const calls = readFileSync(log, "utf8")
    .split("CALL\n")
    .filter(Boolean);
  return { status: result.status, output: result.stdout + result.stderr, calls };
}

describe("db-test runner", () => {
  it.each([
    ["outside GitHub Actions", { GITHUB_ACTIONS: undefined }, "GitHub-hosted Actions runner"],
    ["a self-hosted runner", { RUNNER_ENVIRONMENT: "self-hosted" }, "GitHub-hosted Actions runner"],
    ["no URL", { EDRA_DB_TEST_URL: undefined }, "EDRA_DB_TEST_URL is not set"],
    ["no target name", { EDRA_DB_TEST_TARGET: undefined }, "EDRA_DB_TEST_TARGET is not set"],
    ["a persistent target name", { EDRA_DB_TEST_TARGET: "shared-dev" }, "must identify this disposable CI run"],
    ["a non-URL connection", { EDRA_DB_TEST_URL: "host=db.example.com" }, "must be a postgres://"],
    [
      "a transaction pooler",
      { EDRA_DB_TEST_URL: target.replace(":54322/", ":6543/") },
      "transaction pooler",
    ],
    [
      "a cloud database",
      { EDRA_DB_TEST_URL: "postgresql://postgres:pw@db.example.supabase.co:5432/postgres" },
      "must use the disposable CI database",
    ],
    ["a cloud session pooler", { EDRA_DB_TEST_URL: "postgresql://postgres.example:pw@aws-0-eu.pooler.supabase.com:5432/postgres" }, "must use the disposable CI database"],
    ["a query host override", { EDRA_DB_TEST_URL: target + "?host=cloud.example" }, "without connection overrides"],
    ["another loopback service", { EDRA_DB_TEST_URL: target.replace(":54322/", ":5432/") }, "must use the disposable CI database"],
  ])("rejects %s before connecting", (_, env, message) => {
    const { status, output, calls } = run(runner, [], env);
    expect(status).toBe(2);
    expect(output).toContain(message);
    expect(calls).toEqual([]);
  });

  it.each([
    ["an unmarked target", { FAKE_MARKER: "" }, "no edra_db_test.target marker"],
    ["a different target", { FAKE_MARKER: "shared-dev" }, `expected '${marker}'`],
    ["a read-only replica", { FAKE_READ_ONLY: "true" }, "target is a read-only replica"],
    ["missing migrations", { FAKE_MISSING: "20261009100000" }, "missing: 20261009100000"],
    ["migrations this checkout lacks", { FAKE_EXTRA: "20991231000000" }, "extra: 20991231000000"],
    ["missing fixture privileges", { FAKE_PRIVILEGES: "set role authenticated" }, "lacks fixture privileges: set role"],
    ["colliding fixtures", { FAKE_COLLISIONS: "academies 1" }, "fixtures already exist on the target (academies 1)"],
  ])("rejects %s after only the read-only preflight", (_, env, message) => {
    const { status, output, calls } = run(runner, [], env);
    expect(status).toBe(2);
    expect(output).toContain(message);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("begin transaction read only;");
    expect(calls[0]).not.toMatch(/^\s*(insert into|update \S+ set|delete from|create|alter|grant)\b/im);
  });

  it("keeps the password out of arguments and output", () => {
    const passed = run(runner, ["--check"]);
    expect(passed.status).toBe(0);
    expect(passed.calls[0]).toContain("PGPASSWORD s3cr@t-pw");
    expect(passed.calls[0]).not.toMatch(/ARGV .*s3cr/);
    expect(passed.output).not.toContain("s3cr");

    const failed = run(runner, ["--check"], { FAKE_CONNECT_FAIL: "1" });
    expect(failed.status).toBe(2);
    expect(failed.output).toContain("<host>");
    expect(failed.output).not.toMatch(/s3cr|127\.0\.0\.1/);
  });

  it("writes nothing with --check", () => {
    const { status, output, calls } = run(runner, ["--check"]);
    expect(status).toBe(0);
    expect(output).toContain("--check wrote nothing");
    expect(calls).toHaveLength(1);
  });

  it("runs the selected suites with ON_ERROR_STOP and never starts or resets a stack", () => {
    const { status, output, calls } = run(runner, ["groups_schedules", "attendance"]);
    expect(status).toBe(0);
    expect(output).toContain("passed 2 suite(s): groups_schedules attendance");
    const suiteCalls = calls.slice(1);
    expect(suiteCalls.map((call) => call.match(/FILES (.*)/)?.[1])).toEqual([
      "supabase/tests/groups_schedules.sql",
      "supabase/tests/attendance.sql",
    ]);
    for (const call of suiteCalls) expect(call).toMatch(/ARGV .*-X -v ON_ERROR_STOP=1/);
    expect(readFileSync(log, "utf8")).not.toMatch(/^(docker|supabase) /m);
    expect(readFileSync(runner, "utf8")).not.toMatch(/docker|supabase (start|db reset)/);
  });

  it("stops with a non-zero status when a SQL suite fails", () => {
    const { status, output, calls } = run(runner, ["sessions", "attendance"], { FAKE_FAIL_FILE: "sessions.sql" });
    expect(status).toBe(1);
    expect(output).toContain("FAILED sessions");
    expect(calls.some((call) => call.includes("FILES supabase/tests/attendance.sql"))).toBe(false);
  });

  it(
    "continues across rollback-isolated SQL suites in a full run and prints a redacted failure summary at the tail",
    () => {
      const multiFailPsql = `#!/usr/bin/env bash
orig_args=("$@")
fail_file=""
while [ $# -gt 0 ]; do
  case "$1" in -f) fail_file="$(basename "$2")"; shift 2 ;; *) shift ;; esac
done
if [ "$fail_file" = "sessions.sql" ]; then
  { echo "CALL"; echo "ARGV \${orig_args[*]}"; echo "PGPASSWORD \${PGPASSWORD:-}"; echo "FILES supabase/tests/sessions.sql"; echo ""; } >>"$FAKE_LOG"
  echo "psql:supabase/tests/sessions.sql:4: NOTICE:  harmless setup notice" >&2
  echo "psql:supabase/tests/sessions.sql:12: ERROR:  sessions failed for \${EDRA_DB_TEST_USER}@\${EDRA_DB_TEST_HOST} pw=\${PGPASSWORD}" >&2
  exit 3
fi
if [ "$fail_file" = "student_home.sql" ]; then
  { echo "CALL"; echo "ARGV \${orig_args[*]}"; echo "PGPASSWORD \${PGPASSWORD:-}"; echo "FILES supabase/tests/student_home.sql"; echo ""; } >>"$FAKE_LOG"
  echo "psql:supabase/tests/student_home.sql:88: ERROR:  expected empty units" >&2
  exit 3
fi
exec "$FAKE_BASE_PSQL" "\${orig_args[@]}"
`;
      const basePsql = join(dir, "fake-psql-base");
      writeFileSync(basePsql, fakePsql);
      chmodSync(basePsql, 0o755);
      writeFileSync(join(dir, "psql"), multiFailPsql);
      chmodSync(join(dir, "psql"), 0o755);

      const { status, output, calls } = run(runner, [], { FAKE_BASE_PSQL: basePsql });
      const sqlFiles = readdirSync(join(web, "supabase/tests"))
        .filter((name) => name.endsWith(".sql"))
        .map((name) => `supabase/tests/${name}`);
      const totalSuites = sqlFiles.length + 1;

      expect(status).toBe(1);
      const fileCalls = calls.filter((call) => /FILES supabase\/tests\/\S+\.sql/.test(call));
      expect(fileCalls).toHaveLength(sqlFiles.length);
      for (const call of fileCalls) expect(call).toMatch(/ARGV .*-X -v ON_ERROR_STOP=1/);
      expect(output).toContain("db-test: running concurrency");
      expect(output).not.toMatch(/s3cr|127\.0\.0\.1/);

      const summaryStart = output.indexOf("db-test: failure summary:");
      expect(summaryStart).toBeGreaterThan(-1);
      const tail = output.slice(summaryStart);
      expect(output).toContain(
        `db-test: FAILED 3 of ${totalSuites} suite(s): sessions student_home concurrency (passed ${totalSuites - 3})`,
      );
      expect(tail).toContain(
        "  - sessions (exit 3): psql:supabase/tests/sessions.sql:12: ERROR:  sessions failed for <user>@<host> pw=<password>",
      );
      expect(tail).not.toContain("harmless setup notice");
      expect(tail).toContain("  - student_home (exit 3): psql:supabase/tests/student_home.sql:88: ERROR:  expected empty units");
      expect(tail).toContain("  - concurrency (exit 1): FAIL:");
    },
    15_000,
  );

  it(
    "includes a concurrency failure alongside failed SQL suites in a full run while preserving concurrency safeguards",
    () => {
      const { status, output } = run(runner, [], {
        FAKE_FAIL_FILE: "sessions.sql",
        FAKE_READY: "0",
        FAKE_FAIL_MATCH: "'application_name', 'edra-race-[^']*-1a'",
      });
      const sqlCount = readdirSync(join(web, "supabase/tests")).filter((name) => name.endsWith(".sql")).length;
      const totalSuites = sqlCount + 1;

      expect(status).toBe(1);
      expect(output).toMatch(/retained fixtures for run \S+: academy [0-9a-f-]{36}/);
      expect(output).toContain(`db-test: FAILED 2 of ${totalSuites} suite(s): sessions concurrency (passed ${totalSuites - 2})`);
      const summaryStart = output.indexOf("db-test: failure summary:");
      expect(summaryStart).toBeGreaterThan(-1);
      const tail = output.slice(summaryStart);
      expect(tail).toContain("  - sessions (exit 3): psql:supabase/tests/sessions.sql:10: ERROR:  assertion failed");
      expect(tail).toContain("  - concurrency (exit 1): FAIL: holder 1a ended before holding its lock:");
    },
    15_000,
  );

  it("registers every SQL suite exactly once and runs concurrency last", () => {
    const registered = readFileSync(runner, "utf8")
      .match(/^SQL_SUITES=\(([^)]*)\)/m)?.[1]
      .split(/\s+/)
      .filter(Boolean);
    const files = readdirSync(join(web, "supabase/tests"))
      .filter((name) => name.endsWith(".sql"))
      .map((name) => name.slice(0, -4));
    expect(registered && new Set(registered).size).toBe(registered?.length);
    expect([...(registered ?? [])].sort()).toEqual(files.sort());
    expect(readFileSync(runner, "utf8")).toContain('selected=("${SQL_SUITES[@]}" concurrency)');
  });

  it("rejects an unknown suite", () => {
    const { status, calls } = run(runner, ["everything"]);
    expect(status).toBe(2);
    expect(calls).toEqual([]);
  });
});

describe("concurrency harness", () => {
  it.each([
    ["outside GitHub Actions", { GITHUB_ACTIONS: undefined }],
    ["on a self-hosted runner", { RUNNER_ENVIRONMENT: "self-hosted" }],
    ["with a cloud connection", { EDRA_DB_TEST_CONN: "postgresql://postgres@cloud.example:5432/postgres" }],
    ["with a mismatched port", { EDRA_DB_TEST_PORT: "49152" }],
    ["with a persistent target", { EDRA_DB_TEST_TARGET: "shared-dev" }],
  ])("rejects direct execution %s before connecting", (_, env) => {
    const { status, calls } = run(concurrency, [], {
      EDRA_DB_TEST_CONN: "postgresql://postgres@127.0.0.1:54322/postgres",
      EDRA_DB_TEST_RUN: "20261012t000000z-abcd",
      ...env,
    });
    expect(status).toBe(2);
    expect(calls).toEqual([]);
  });

  it("refuses to run without the runner's validated target", () => {
    const { status, output, calls } = run(concurrency, []);
    expect(status).toBe(2);
    expect(output).toContain("run through npm run test:db");
    expect(calls).toEqual([]);
  });

  it("fails when a lock holder errors instead of letting the background failure disappear", () => {
    const { status, output } = run(runner, ["concurrency"], {
      EDRA_DB_TEST_PORT: "49152",
      EDRA_DB_TEST_URL: target.replace(":54322/", ":49152/"),
      FAKE_READY: "0",
      FAKE_FAIL_MATCH: "'application_name', 'edra-race-[^']*-1a'",
    });
    expect(status).toBe(1);
    expect(output).toContain("holder 1a ended before holding its lock");
    expect(output).toContain("FAILED concurrency");
    expect(output).toMatch(/retained fixtures for run \S+: academy [0-9a-f-]{36}/);
  });

  it("does not count a lost connection as the expected rejection", () => {
    const { status, output } = run(runner, ["concurrency"], {
      FAKE_FAIL_MATCH: "'application_name', 'edra-race-[^']*-1b'",
      FAKE_FAIL_CODE: "2",
      FAKE_FAIL_MESSAGE: "server closed the connection unexpectedly",
    });
    expect(status).toBe(1);
    expect(output).toContain("schedule created on a group archived concurrently (status 2)");
  });

  it("re-checks the target marker before writing", () => {
    const env = {
      EDRA_DB_TEST_CONN: "postgresql://postgres@127.0.0.1:54322/postgres",
      EDRA_DB_TEST_RUN: "20261012t000000z-abcd",
      FAKE_MARKER: "shared-dev",
    };
    const { status, output, calls } = run(concurrency, [], env);
    expect(status).toBe(2);
    expect(output).toContain("target marker does not match");
    expect(calls).toHaveLength(1);
  });
});
