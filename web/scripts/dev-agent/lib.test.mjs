import assert from "node:assert/strict";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  UsageError, authorizeUrl, chooseServer, credentialPath, filterPersonas, loadCredential, localOrigin, parseOptions, resolvePersona, saveCredential,
} from "./lib.mjs";

test("accepts only local Edra development hosts and maps them to the staff origin", () => {
  assert.equal(localOrigin("http://app.edra.localhost:3001/code/students?x=1"), "http://app.edra.localhost:3001");
  assert.equal(localOrigin("http://learn.edra.localhost:3002/code"), "http://app.edra.localhost:3002");
  for (const value of ["https://app.edra.localhost:3000", "http://app.edra.localhost:8080", "https://abc.trycloudflare.com", "https://app.edra.school",
    "http://127.0.0.1:3000", "not a url"]) {
    assert.throws(() => localOrigin(value), UsageError, value);
  }
});

test("builds the consent URL on the local staff origin", () => {
  const url = new URL(authorizeUrl("http://app.edra.localhost:3000", { redirectUri: "http://127.0.0.1:51235/callback", state: "s", challenge: "c", label: "Agent" }));
  assert.equal(url.pathname, "/auth/dev-agent");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("label"), "Agent");
});

test("stores the runner credential privately outside the checkout", () => {
  const home = mkdtempSync(join(tmpdir(), "edra-agent-"));
  const path = credentialPath({ XDG_CONFIG_HOME: home });
  assert.equal(path, join(home, "edra", "dev-agent.json"));
  saveCredential(path, { origin: "http://app.edra.localhost:3000", token: "t" });
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(statSync(join(home, "edra")).mode & 0o777, 0o700);
  assert.equal(loadCredential(path).token, "t");
});

test("prefers the task checkout, reports another checkout's limits and starts only when none runs", () => {
  const other = { edra: true, agentApi: false, checkout: "/work/other/web", origin: "http://app.edra.localhost:3000" };
  const own = { edra: true, agentApi: true, checkout: "/work/task/web", origin: "http://app.edra.localhost:3001" };
  assert.deepEqual(chooseServer([other, own], "/work/task/web"), { action: "reuse", server: own, matchesTaskCheckout: true });
  const reuse = chooseServer([other, { edra: false, checkout: null }], "/work/task/web");
  assert.equal(reuse.server, other);
  assert.equal(reuse.matchesTaskCheckout, false);
  assert.match(reuse.limits, /cannot prove edits/);
  assert.match(reuse.limits, /no local agent API/);
  assert.deepEqual(chooseServer([{ edra: false }], "/work/task/web"), { action: "start" });
  assert.deepEqual(chooseServer([], "/work/task/web"), { action: "start" });
});

const personas = {
  academy: { slug: "code" },
  staff: [
    { logicalId: "account:staff:owner", role: "owner", displayName: "Owner" },
    { logicalId: "account:staff:instructor-a", role: "instructor", displayName: "Amr" },
    { logicalId: "account:staff:instructor-b", role: "instructor", displayName: "Basma" },
  ],
  students: [
    { logicalId: "account:student:s1", displayName: "Nour Online", recordId: "c0000000-0000-4000-8000-000000000001" },
    { logicalId: "account:student:s2", displayName: "Omar", recordId: "c0000000-0000-4000-8000-000000000002", shared: true, academies: ["code", "edra-dev-aa0f29a1"] },
  ],
};

test("resolves personas by role and position, logical ID or student record", () => {
  assert.equal(resolvePersona(personas, "owner").logicalId, "account:staff:owner");
  assert.equal(resolvePersona(personas, "instructor").displayName, "Amr");
  assert.equal(resolvePersona(personas, "instructor:2").displayName, "Basma");
  assert.equal(resolvePersona(personas, "instructor:3"), null);
  assert.equal(resolvePersona(personas, "student:2").displayName, "Omar");
  assert.equal(resolvePersona(personas, "shared").displayName, "Omar");
  assert.equal(resolvePersona(personas, "shared:2"), null);
  assert.equal(resolvePersona(personas, "c0000000-0000-4000-8000-000000000001").displayName, "Nour Online");
  assert.equal(resolvePersona(personas, "account:staff:instructor-b").displayName, "Basma");
  assert.equal(resolvePersona(personas, "account:staff:elsewhere"), null);
  assert.equal(resolvePersona(personas, "head_admin"), null);
  assert.equal(resolvePersona(personas, "root"), null);
});

test("filters large persona lists", () => {
  assert.deepEqual(filterPersonas(personas, { role: "instructor" }).staff.map((entry) => entry.displayName), ["Amr", "Basma"]);
  assert.equal(filterPersonas(personas, { role: "instructor" }).students.length, 0);
  const search = filterPersonas(personas, { role: "student", search: "nour" });
  assert.deepEqual([search.staff.length, search.students.length, search.studentsTotal], [0, 1, 1]);
  assert.equal(filterPersonas(personas, { role: "student", search: "edra-dev-aa0f29a1" }).students[0].displayName, "Omar");
  assert.equal(filterPersonas(personas, { limit: "1" }).students.length, 1);
  assert.throws(() => filterPersonas(personas, { limit: "0" }), UsageError);
});

test("parses options strictly", () => {
  assert.deepEqual(parseOptions(["x", "--academy", "code", "--launch"], { booleans: ["launch"], values: ["academy"] }), { positional: ["x"], options: { academy: "code", launch: true } });
  assert.throws(() => parseOptions(["--token", "t"], { values: ["academy"] }), UsageError);
  assert.throws(() => parseOptions(["--academy"], { values: ["academy"] }), UsageError);
});
