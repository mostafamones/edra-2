import assert from "node:assert/strict";
import { test } from "node:test";

import type { AcademiesResult, AcademiesService, AcademyDetail, ConnectedAcademy } from "../../api/academies.ts";
import { AccountScope } from "../../core/scope.ts";
import { deferred, flush } from "../registration/testSupport.ts";
import { ACADEMY_MESSAGES, accessStatus, yearSpan } from "../academy/messages.ts";
import { LANDING_STAGES, WELCOME_MOTION, stageDelay, welcomeHold } from "../academy/motion.ts";
import { HomeModel } from "./homeModel.ts";
import { ALL_ACADEMIES, academySelection, type HomeSelection } from "./selection.ts";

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

function harness(lists: Reply<readonly ConnectedAcademy[]>[], details: (id: string) => Reply<AcademyDetail>, preferredId: string | HomeSelection | null = null) {
  const calls: string[] = [];
  const service: AcademiesService = {
    list: async () => (calls.push("list"), lists.length > 1 ? lists.shift()! : lists[0]!),
    detail: async (id) => (calls.push(`detail:${id}`), details(id)),
  };
  const scope = new AccountScope("user-1");
  const selections: string[] = [];
  const preferred = typeof preferredId === "string" ? academySelection(preferredId) : preferredId;
  const model = new HomeModel({ service, scope, preferred, onSelect: (selection) => selections.push(selection.kind === "all" ? "all" : selection.academyId) });
  return { model, calls, scope, selections };
}

const selectedId = (model: HomeModel) => (model.selection?.kind === "academy" ? model.selection.academyId : model.selection?.kind ?? null);

const both: AcademiesResult<readonly ConnectedAcademy[]> = { ok: true, value: [academy(A, "Newton"), academy(B, "Language Studio")] };
const ok = (id: string) => ({ ok: true as const, value: detailOf(id, id === A ? "Newton" : "Language Studio") });

test("opens the preferred (just joined) academy, else the first listed", async () => {
  let { model, calls } = harness([both], ok, B);
  model.start();
  await flush();
  assert.equal(model.phase, "ready");
  assert.equal(selectedId(model), B);
  assert.deepEqual(calls, ["list", `detail:${B}`]);
  assert.equal(model.detail.status, "ready");
  ({ model } = harness([both], ok, "00000000-0000-4000-8000-000000000000"));
  model.start();
  await flush();
  assert.equal(selectedId(model), A);
});

test("no connected academy is empty Home; a failed list offers Try again", async () => {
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
  model.select(academySelection(B));
  await flush();
  slowA.resolve(ok(A));
  await flush();
  assert.equal(selectedId(model), B);
  assert.equal(model.detail.status === "ready" && model.detail.detail.academy.id, B);
  assert.deepEqual(selections, [B]);
  model.select(academySelection("00000000-0000-4000-8000-000000000000"));
  assert.equal(selectedId(model), B, "an unlisted academy can't be selected");
});

test("a disconnected academy reloads the list; an ended account commits nothing", async () => {
  const { model, calls, selections } = harness([both, { ok: true, value: [academy(B, "Language Studio")] }], (id) => (id === A ? { ok: false, error: "not_connected" } : ok(id)));
  model.start();
  await flush();
  assert.equal(model.detail.status === "failed" && model.detail.gone, true);
  model.retry();
  await flush();
  assert.equal(selectedId(model), B);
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
  assert.equal(accessStatus("active", "Newton"), null);
  assert.equal(accessStatus("not_started", "Newton")?.title, "Classes haven’t started yet");
  assert.deepEqual(accessStatus("suspended", "Newton"), { tone: "danger", title: "Online access suspended", message: "Contact Newton to restore access." });
  assert.equal(accessStatus("no_current_year", "Newton")?.tone, "info");
  assert.equal(yearSpan(2026), "2026–27");
  assert.equal(yearSpan(2099), "2099–00");
  assert.ok(welcomeHold(true) < welcomeHold(false));
  assert.equal(welcomeHold(true), WELCOME_MOTION.reducedHoldMs);
  assert.deepEqual(LANDING_STAGES.map(stageDelay), [0, 70, 140, 210, 280, 350]);
});

test("All academies is offered only with several academies, loads no detail and is remembered", async () => {
  const { model, calls, selections } = harness([both], ok);
  model.start();
  await flush();
  assert.equal(model.offersAll, true);
  model.select(ALL_ACADEMIES);
  await flush();
  assert.equal(selectedId(model), "all");
  assert.equal(model.selected, null);
  assert.deepEqual(calls, ["list", `detail:${A}`]);
  assert.deepEqual(selections, ["all"]);
  model.select(academySelection(B));
  await flush();
  assert.equal(model.detail.status === "ready" && model.detail.detail.academy.id, B);

  const single = harness([{ ok: true, value: [academy(A, "Newton")] }], ok, ALL_ACADEMIES);
  single.model.start();
  await flush();
  assert.equal(single.model.offersAll, false);
  assert.equal(selectedId(single.model), A, "a remembered All falls back to the only academy");
  single.model.select(ALL_ACADEMIES);
  assert.equal(selectedId(single.model), A);

  const remembered = harness([both], ok, ALL_ACADEMIES);
  remembered.model.start();
  await flush();
  assert.equal(selectedId(remembered.model), "all");
  assert.deepEqual(remembered.calls, ["list"]);
});

test("a late detail answer is dropped after switching to All academies", async () => {
  const slow = deferred<AcademiesResult<AcademyDetail>>();
  const { model } = harness([both], () => slow.promise);
  model.start();
  await flush();
  model.select(ALL_ACADEMIES);
  slow.resolve(ok(A));
  await flush();
  assert.equal(selectedId(model), "all");
  assert.equal(model.detail.status, "loading");
});

test("refresh keeps the view, the selection and reports failure inline", async () => {
  const lists: Reply<readonly ConnectedAcademy[]>[] = [both, { ok: false, error: "network" }, both];
  let detailCalls = 0;
  const { model } = harness(lists, (id) => (detailCalls++, ok(id)), B);
  model.start();
  await flush();
  const before = model.detail;
  model.refresh();
  assert.equal(model.refreshing, true);
  assert.equal(model.detail, before, "the current view stays while refreshing");
  await flush();
  assert.equal(model.refreshing, false);
  assert.equal(model.refreshError, ACADEMY_MESSAGES.network);
  assert.equal(model.phase, "ready");
  assert.equal(model.detail, before);
  model.refresh();
  await flush();
  assert.equal(model.refreshError, null);
  assert.equal(selectedId(model), B);
  assert.equal(model.refreshCount, 1);
  assert.equal(detailCalls, 2);
});

test("refresh drops a disconnected selection, empties Home or blocks on lost authority", async () => {
  let h = harness([both, { ok: true, value: [academy(A, "Newton")] }], ok, B);
  h.model.start();
  await flush();
  h.model.refresh();
  await flush();
  assert.equal(selectedId(h.model), A);
  assert.deepEqual(h.selections, [A]);
  assert.equal(h.model.detail.status === "ready" && h.model.detail.detail.academy.id, A);

  h = harness([both, { ok: true, value: [] }], ok);
  h.model.start();
  await flush();
  h.model.refresh();
  await flush();
  assert.equal(h.model.phase, "empty");

  h = harness([both, { ok: false, error: "student_required" }], ok);
  h.model.start();
  await flush();
  h.model.refresh();
  await flush();
  assert.equal(h.model.phase, "blocked");
  assert.equal(h.model.academies.length, 0, "prohibited data is cleared");
  assert.equal(h.model.detail.status, "loading");
});

test("choosing an academy during a refresh supersedes it", async () => {
  const gate = deferred<AcademiesResult<readonly ConnectedAcademy[]>>();
  const { model } = harness([both, gate.promise], ok);
  model.start();
  await flush();
  model.refresh();
  model.select(academySelection(B));
  assert.equal(model.refreshing, false);
  gate.resolve({ ok: true, value: [academy(A, "Newton")] });
  await flush();
  assert.equal(selectedId(model), B);
  assert.equal(model.academies.length, 2);
});
