import assert from "node:assert/strict";
import { test } from "node:test";

import type { StudentId, StudentIdsResult, StudentIdsService } from "../../api/studentIds.ts";
import { AccountScope } from "../../core/scope.ts";
import { StudentIdModel, initialIndex } from "./idModel.ts";
import { cardHeaderLabel, cardYear, detailRows } from "./messages.ts";
import { shouldCloseId } from "./routeGuard.ts";

const A = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789a1";
const B = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789b2";
const C = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789c3";

const id = (academyId: string, name: string, overrides: Partial<StudentId> = {}): StudentId => ({
  academy: { id: academyId, name, slug: name.toLowerCase(), icon: "school", bannerArtwork: "physics/orbit", bannerColor: null },
  startYear: 2026,
  access: "active",
  record: { fullName: "Maya Hassan", levelName: "Second Secondary" },
  details: { trackName: "Science", groupName: "Group A", participationType: "in_person" },
  studentCode: "NWT-04281",
  qrPayload: "NWT-04281",
  ...overrides,
});
const ids = [id(A, "Atlas"), id(B, "Newton", { access: "suspended", studentCode: null, qrPayload: null })];

/** Replies resolve only when released, so ordering and late answers can be exercised. */
function service() {
  const pending: { resolve: (result: StudentIdsResult) => void; signal?: AbortSignal }[] = [];
  const source: StudentIdsService = {
    list: ({ signal }) => new Promise((resolve) => pending.push({ resolve, signal })),
  };
  return { source, pending };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

test("opens the selected academy's ID, or the first available in All academies", () => {
  assert.equal(initialIndex(ids, B), 1);
  assert.equal(initialIndex(ids, null), 0);
  assert.equal(initialIndex(ids, C), 0, "an academy without an ID falls back to the first one");
  assert.equal(initialIndex([], null), 0);
});

test("loads, switches by tab or swipe and never remembers the last ID", async () => {
  const { source, pending } = service();
  const scope = new AccountScope("user-1");
  const model = new StudentIdModel({ service: source, scope, academyId: B });
  model.start();
  assert.equal(model.phase, "loading");
  pending[0]!.resolve({ ok: true, value: ids });
  await flush();
  assert.equal(model.phase, "ready");
  assert.equal(model.current?.academy.id, B);
  model.show(0);
  assert.equal(model.current?.academy.id, A);
  for (const invalid of [NaN, Infinity, -1, 0.5, 5]) {
    model.show(invalid);
    assert.equal(model.index, 0, `invalid page ${invalid} is ignored`);
    assert.equal(model.current?.academy.id, A);
  }
  model.dispose();

  const again = new StudentIdModel({ service: source, scope, academyId: B });
  again.start();
  pending[1]!.resolve({ ok: true, value: ids });
  await flush();
  assert.equal(again.current?.academy.id, B, "a new visit opens the selection again");
  again.dispose();
});

test("no ID is the empty state; failures offer retry; staff accounts are blocked", async () => {
  const { source, pending } = service();
  const model = new StudentIdModel({ service: source, scope: new AccountScope("user-1"), academyId: null });
  model.start();
  pending[0]!.resolve({ ok: true, value: [] });
  await flush();
  assert.equal(model.phase, "empty");
  assert.equal(model.current, null);

  model.retry();
  pending[1]!.resolve({ ok: false, error: "network" });
  await flush();
  assert.equal(model.phase, "failed");
  assert.ok(model.error);

  model.retry();
  assert.equal(model.phase, "loading");
  pending[2]!.resolve({ ok: false, error: "student_required" });
  await flush();
  assert.equal(model.phase, "blocked");
  model.retry();
  assert.equal(pending.length, 3, "blocked does not retry");
});

test("unauthenticated and cancelled answers show nothing new", async () => {
  for (const error of ["unauthenticated", "cancelled"] as const) {
    const { source, pending } = service();
    const model = new StudentIdModel({ service: source, scope: new AccountScope("user-1"), academyId: null });
    model.start();
    pending[0]!.resolve({ ok: false, error });
    await flush();
    assert.equal(model.phase, "loading");
    assert.equal(model.error, null);
  }
});

test("an ended account drops the codes at once and ignores a late answer", async () => {
  const { source, pending } = service();
  const scope = new AccountScope("user-1");
  const model = new StudentIdModel({ service: source, scope, academyId: null });
  model.start();
  pending[0]!.resolve({ ok: true, value: ids });
  await flush();
  assert.equal(model.ids.length, 2);
  model.retry();
  assert.equal(pending.length, 1, "ready does not reload");

  scope.end();
  assert.deepEqual(model.ids, []);
  assert.equal(model.current, null);

  const late = new StudentIdModel({ service: source, scope: new AccountScope("user-2"), academyId: null });
  late.start();
  const lateScope = new AccountScope("user-3");
  const other = new StudentIdModel({ service: source, scope: lateScope, academyId: null });
  other.start();
  lateScope.end();
  assert.ok(pending[2]!.signal?.aborted, "the ended account's request is aborted");
  pending[2]!.resolve({ ok: true, value: ids });
  await flush();
  assert.deepEqual(other.ids, []);
  late.dispose();
  pending[1]!.resolve({ ok: true, value: ids });
  await flush();
  assert.deepEqual(late.ids, [], "nothing commits after dispose");
});

test("card copy: accessible year, academy details off the face", () => {
  const card = id(A, "Atlas");
  assert.equal(cardYear(card), "2026–27");
  assert.equal(cardHeaderLabel(card), "Atlas, Academic year 2026 to 2027");
  assert.equal(cardHeaderLabel({ ...card, startYear: null }), "Atlas");
  assert.equal(cardYear({ ...card, startYear: null }), null);
  assert.deepEqual(detailRows(card), [["Level", "Second Secondary"], ["Track", "Science"], ["Group", "Group A"], ["Participation", "In person"]]);
  assert.deepEqual(detailRows(ids[1]!).map(([label]) => label), ["Level", "Track", "Group", "Participation"]);
  assert.deepEqual(detailRows({ ...card, record: { fullName: "M", levelName: null }, details: { trackName: null, groupName: null, participationType: "online_only" } }), [["Participation", "Online only"]]);
});

test("the route closes for a missing service, an ended account or another account", () => {
  const owner = new AccountScope("user-1");
  assert.equal(shouldCloseId(owner, owner, true), false);
  assert.equal(shouldCloseId(owner, owner, false), true);
  assert.equal(shouldCloseId(null, null, true), true);
  assert.equal(shouldCloseId(owner, new AccountScope("user-2"), true), true);
  assert.equal(shouldCloseId(owner, null, true), true);
  owner.end();
  assert.equal(shouldCloseId(owner, owner, true), true);
});
