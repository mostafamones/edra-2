import assert from "node:assert/strict";
import { test } from "node:test";

import type { AcademiesResult, AcademiesService, AcademyDetail, ConnectedAcademy } from "../../api/academies.ts";
import { AccountScope } from "../../core/scope.ts";
import { deferred, flush } from "../registration/testSupport.ts";
import { AcademyLandingModel } from "./academyLanding.ts";
import { ACADEMY_MESSAGES, accessMessage } from "./messages.ts";
import { LANDING_STAGES, WELCOME_MOTION, stageDelay, welcomeHold } from "./motion.ts";

const A = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789a1";
const B = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789b2";
const academy = (id: string, name: string): ConnectedAcademy => ({ id, name, slug: null, access: "active", participationType: "in_person" });
const detailOf = (id: string, name: string): AcademyDetail => ({
  academy: { id, name, slug: null, icon: null },
  startYear: 2026,
  access: "active",
  record: { fullName: "Maya Hassan", levelName: "Second Secondary", trackName: null, groupName: null, participationType: "in_person" },
});

type Reply<T> = AcademiesResult<T> | Promise<AcademiesResult<T>>;

function harness(lists: Reply<readonly ConnectedAcademy[]>[], details: (id: string) => Reply<AcademyDetail>, preferredId: string | null = null) {
  const calls: string[] = [];
  const service: AcademiesService = {
    list: async () => (calls.push("list"), lists.length > 1 ? lists.shift()! : lists[0]!),
    detail: async (id) => (calls.push(`detail:${id}`), details(id)),
  };
  const scope = new AccountScope("user-1");
  const selections: string[] = [];
  const model = new AcademyLandingModel({ service, scope, preferredId, onSelect: (id) => selections.push(id) });
  return { model, calls, scope, selections };
}

const both: AcademiesResult<readonly ConnectedAcademy[]> = { ok: true, value: [academy(A, "Newton"), academy(B, "Language Studio")] };
const ok = (id: string) => ({ ok: true as const, value: detailOf(id, id === A ? "Newton" : "Language Studio") });

test("opens the preferred (just joined) academy, else the first listed", async () => {
  let { model, calls } = harness([both], ok, B);
  model.start();
  await flush();
  assert.equal(model.phase, "ready");
  assert.equal(model.selectedId, B);
  assert.deepEqual(calls, ["list", `detail:${B}`]);
  assert.equal(model.detail.status, "ready");
  ({ model } = harness([both], ok, "00000000-0000-4000-8000-000000000000"));
  model.start();
  await flush();
  assert.equal(model.selectedId, A);
});

test("no connected academy is the empty landing; a failed list offers Try again", async () => {
  let { model } = harness([{ ok: true, value: [] }], ok);
  model.start();
  await flush();
  assert.equal(model.phase, "empty");
  ({ model } = harness([{ ok: false, error: "network" }, both], ok));
  model.start();
  await flush();
  assert.equal(model.phase, "failed");
  assert.equal(model.error, ACADEMY_MESSAGES.network);
  model.retry();
  await flush();
  assert.equal(model.phase, "ready");
});

test("staff accounts are blocked, from the list or the detail", async () => {
  let { model } = harness([{ ok: false, error: "student_required" }], ok);
  model.start();
  await flush();
  assert.equal(model.phase, "blocked");
  ({ model } = harness([both], () => ({ ok: false, error: "phone_unverified" })));
  model.start();
  await flush();
  assert.equal(model.phase, "blocked");
  assert.equal(model.error, ACADEMY_MESSAGES.phoneUnverified);
});

test("switching academies drops the earlier academy's late answer", async () => {
  const slowA = deferred<AcademiesResult<AcademyDetail>>();
  let first = true;
  const { model, selections } = harness([both], (id) => {
    if (id === A && first) {
      first = false;
      return slowA.promise;
    }
    return ok(id);
  });
  model.start();
  await flush();
  model.select(B);
  await flush();
  slowA.resolve(ok(A));
  await flush();
  assert.equal(model.selectedId, B);
  assert.equal(model.detail.status === "ready" && model.detail.detail.academy.id, B);
  assert.deepEqual(selections, [B]);
  model.select("00000000-0000-4000-8000-000000000000");
  assert.equal(model.selectedId, B, "an unlisted academy can't be selected");
});

test("a disconnected academy reloads the list; an ended account commits nothing", async () => {
  const { model, calls, selections } = harness([both, { ok: true, value: [academy(B, "Language Studio")] }], (id) => (id === A ? { ok: false, error: "not_connected" } : ok(id)));
  model.start();
  await flush();
  assert.equal(model.detail.status === "failed" && model.detail.gone, true);
  model.retry();
  await flush();
  assert.equal(model.selectedId, B);
  assert.deepEqual(selections, [B]);
  assert.deepEqual(calls, ["list", `detail:${A}`, "list", `detail:${B}`]);

  const gate = deferred<AcademiesResult<readonly ConnectedAcademy[]>>();
  const ended = harness([gate.promise], ok);
  ended.model.start();
  ended.scope.end();
  gate.resolve(both);
  await flush();
  assert.equal(ended.model.phase, "loading");
  assert.equal(ended.model.academies.length, 0);
});

test("access states and motion timing", () => {
  assert.equal(accessMessage("active"), null);
  assert.equal(accessMessage("not_started")?.tone, "info");
  assert.equal(accessMessage("suspended")?.tone, "warning");
  assert.ok(welcomeHold(true) < welcomeHold(false));
  assert.equal(welcomeHold(true), WELCOME_MOTION.reducedHoldMs);
  assert.deepEqual(LANDING_STAGES.map(stageDelay), [0, 70, 140, 210, 280, 350]);
});
