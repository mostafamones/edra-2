import assert from "node:assert/strict";
import { test } from "node:test";

import type { ConnectedAcademy } from "../../api/academies.ts";
import type {
  DetailResult,
  LessonCall,
  LessonDetail,
  LessonDetailsService,
  LessonItem,
  LessonPage,
  LessonRow,
  UnitCall,
  UnitNode,
  UnitPage,
  UnitSection,
} from "../../api/studentLessons.ts";
import { AccountScope } from "../../core/scope.ts";
import { deferred, flush } from "../registration/testSupport.ts";
import { canExtend, canRedeemCoupon, duration, itemHandler, itemView, lessonAccess, prerequisiteViews, primaryPlay } from "./lessonPage.ts";
import { LESSONS_MESSAGES, PAGE_MESSAGES } from "./messages.ts";
import { mediaNeighbor } from "./media.ts";
import { LessonModel, UnitModel, unavailableStatus } from "./pageModels.ts";
import { lessonNumbers, pathTo, sectionCount, UnitMemory, unitRows } from "./unitPage.ts";

const A = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789a1";
const U = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789b2";
const S1 = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789c1";
const S2 = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789c2";
const S3 = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789c3";
const id = (n: number) => `6f1c2f0e-8a4b-4c1d-9e2f-0000000000${String(n).padStart(2, "0")}`;

const row = (n: number, state: LessonRow["state"], extra: Partial<LessonRow> = {}): LessonRow => ({
  kind: "lesson",
  id: id(n),
  title: `Lesson ${n}`,
  state,
  lockReason: state === "locked" ? "access" : null,
  blocker: null,
  access: state === "upcoming" ? null : { status: "active", expiresAt: null },
  progress: state === "upcoming" ? null : { completed: 0, total: 2 },
  publishedAt: null,
  scheduledFor: state === "upcoming" ? "2026-12-22T14:00:00.000Z" : null,
  artwork: null,
  continue: false,
  ...extra,
});
const section = (sectionId: string, children: UnitNode[], completed = 0, total = children.length): UnitSection => ({
  kind: "section",
  id: sectionId,
  title: `Section ${sectionId.slice(-2)}`,
  artwork: null,
  lessons: { completed, total, upcoming: 0 },
  children,
});

// Unit: S1 [1 completed, 2 completed], S2 [S3 [4 resume (continue)], 5 locked], 6 start, 7 upcoming
const TREE: UnitNode[] = [
  section(S1, [row(1, "completed"), row(2, "completed")], 2, 2),
  section(S2, [section(S3, [row(4, "resume", { continue: true })]), row(5, "locked", { lockReason: "lesson_order", blocker: { lessonId: id(4), title: "Lesson 4" } })], 0, 2),
  row(6, "start"),
  row(7, "upcoming"),
];

const unitPage = (extra: Partial<UnitPage> = {}): UnitPage => ({
  scope: "mine",
  academy: { id: A, name: "Newton", slug: "newton", access: "active", artwork: null },
  truncated: false,
  unit: { kind: "unit", id: U, title: "Circular motion", artwork: null, lessons: { completed: 2, total: 5, upcoming: 1 }, continueLessonId: id(4) },
  expand: [S2],
  children: TREE,
  ...extra,
});

const item = (kind: LessonItem["kind"], extra: Partial<LessonItem> = {}): LessonItem => ({
  id: id(40 + ["explanation", "document", "assessment", "answer"].indexOf(kind)),
  kind,
  title: kind,
  available: true,
  assessmentKind: kind === "assessment" || kind === "answer" ? "assignment" : null,
  assessmentId: kind === "assessment" || kind === "answer" ? id(50) : null,
  progress: null,
  ...extra,
});

const detail = (state: LessonDetail["state"], extra: Partial<LessonDetail> = {}): LessonDetail => ({
  id: id(4),
  title: "Centripetal acceleration",
  description: "",
  state,
  lockReason: state === "locked" ? "access" : null,
  blocker: null,
  access: { status: state === "expired" ? "expired" : state === "revoked" ? "revoked" : state === "locked" ? "locked" : "active", expiresAt: null },
  accessDays: 14,
  extensionAvailable: false,
  couponType: null,
  prerequisitesMet: true,
  prerequisites: [],
  progress: { completed: 1, total: 4 },
  items: [item("explanation"), item("document"), item("assessment"), item("answer")],
  ...extra,
});

const lessonPage = (lesson: LessonDetail = detail("resume")): LessonPage => ({
  academy: { id: A, name: "Newton", slug: "newton", access: "active" },
  lesson,
  place: { path: [{ id: U, title: "Circular motion" }], next: { id: id(5), title: "Lesson 5" } },
});

const academy = (access: ConnectedAcademy["access"] = "active"): ConnectedAcademy => ({ id: A, name: "Newton", access }) as unknown as ConnectedAcademy;

/** A scripted detail service: each read waits for the test to answer it. */
function scripted() {
  const unitCalls: { call: UnitCall; answer: (result: DetailResult<UnitPage>) => void }[] = [];
  const lessonCalls: { call: LessonCall; answer: (result: DetailResult<LessonPage>) => void }[] = [];
  const service: LessonDetailsService = {
    unit(call) {
      const pending = deferred<DetailResult<UnitPage>>();
      unitCalls.push({ call, answer: pending.resolve });
      return pending.promise;
    },
    lesson(call) {
      const pending = deferred<DetailResult<LessonPage>>();
      lessonCalls.push({ call, answer: pending.resolve });
      return pending.promise;
    },
  };
  return { service, unitCalls, lessonCalls };
}

function unitHarness(memory?: UnitMemory, scope = new AccountScope("student-1")) {
  const { service, unitCalls } = scripted();
  const model = new UnitModel({ service, scope, academyId: A, unitId: U, show: "mine", memory: memory ?? new UnitMemory(scope) });
  return { model, unitCalls, scope };
}

// ---------------------------------------------------------------------------------------------------------
// Unit presentation

test("unit rows keep tree order, show children only when expanded and number published lessons over the unit", () => {
  assert.deepEqual([...lessonNumbers(TREE).entries()], [[id(1), 1], [id(2), 2], [id(4), 3], [id(5), 4], [id(6), 5]]);
  const collapsed = unitRows(TREE, new Set(), "Newton");
  assert.deepEqual(collapsed.map((r) => (r.kind === "section" ? r.id : r.row.id)), [S1, S2, id(6), id(7)]);
  const open = unitRows(TREE, new Set([S2, S3]), "Newton");
  assert.deepEqual(open.map((r) => `${r.kind === "section" ? r.id : r.row.id}@${r.depth}`), [`${S1}@0`, `${S2}@0`, `${S3}@1`, `${id(4)}@2`, `${id(5)}@1`, `${id(6)}@0`, `${id(7)}@0`]);
  const lesson4 = open.find((r) => r.kind === "lesson" && r.row.id === id(4));
  assert.equal(lesson4?.kind === "lesson" ? lesson4.number : null, "03", "a number never depends on expansion");
  const upcoming = open.find((r) => r.kind === "lesson" && r.row.id === id(7));
  assert.ok(upcoming?.kind === "lesson" && upcoming.number === null && !upcoming.openable);
  const locked = open.find((r) => r.kind === "lesson" && r.row.id === id(5));
  assert.ok(locked?.kind === "lesson" && locked.openable && locked.status.detail === "After Lesson 4");
  const s1 = open[0]!;
  assert.ok(s1.kind === "section" && s1.count === "2 / 2" && !s1.expanded && s1.progressLabel === "Completed · 2 lessons");
  assert.equal(sectionCount({ completed: 0, total: 0, upcoming: 2 }), null);
});

test("paths lead to nested lessons, and memory is per account, academy, unit and scope", () => {
  assert.deepEqual(pathTo(TREE, id(4)), [S2, S3]);
  assert.deepEqual(pathTo(TREE, id(6)), []);
  assert.equal(pathTo(TREE, id(99)), null);
  const scope = new AccountScope("student-1");
  const memory = new UnitMemory(scope);
  const key = UnitMemory.key(A, U, "mine");
  memory.save(scope, key, { expanded: [S1] });
  memory.save(scope, key, { offset: 240 });
  assert.deepEqual(memory.get(scope, key), { expanded: [S1], offset: 240 });
  assert.equal(memory.get(scope, UnitMemory.key(A, U, "all")), null, "Show all keeps its own place");
  assert.equal(memory.get(new AccountScope("student-2"), key), null, "another account sees nothing");
  memory.forgetAcademy(A);
  assert.equal(memory.get(scope, key), null);
  memory.save(scope, key, { offset: 1 });
  scope.end();
  assert.equal(memory.get(scope, key), null, "an ended account reads nothing");
});

// ---------------------------------------------------------------------------------------------------------
// Lesson presentation

test("the lesson page reads access before progress, with text for every state", () => {
  const resume = lessonAccess(detail("resume", { access: { status: "active", expiresAt: "2026-12-17T08:00:00.000Z" } }), "Newton", "en-GB");
  assert.equal(resume.title, PAGE_MESSAGES.inProgress);
  assert.equal(resume.activities, "1 of 4 activities complete");
  assert.match(resume.detail ?? "", /^Access until /);
  assert.equal(lessonAccess(detail("completed"), "Newton").title, "Watched");
  assert.equal(lessonAccess(detail("start"), "Newton").title, "Not started");
  const ordered = lessonAccess(detail("locked", { lockReason: "lesson_order", blocker: { lessonId: id(3), title: "Lesson 3" } }), "Newton");
  assert.deepEqual([ordered.detail, ordered.blocker], ["Watch Lesson 3 first", { lessonId: id(3), title: "Lesson 3" }]);
  const hidden = lessonAccess(detail("locked", { lockReason: "lesson_order", blocker: { lessonId: null, title: null } }), "Newton");
  assert.deepEqual([hidden.detail, hidden.blocker], ["Watch an earlier lesson first", null]);
  const expired = lessonAccess(detail("expired", { progress: { completed: 4, total: 4 }, access: { status: "expired", expiresAt: "2026-12-14T18:00:00.000Z" } }), "Newton", "en-GB");
  assert.equal(expired.title, "Lesson access expired");
  assert.equal(expired.activities, null, "progress doesn't read over lost access");
  assert.match(expired.detail ?? "", /14 Dec/);
  assert.deepEqual([lessonAccess(detail("revoked"), "Newton").title, lessonAccess(detail("revoked"), "Newton").detail], ["Access revoked", "Contact Newton"]);
});

test("activities follow teaching order; material honours the lesson's gate and work its own availability", () => {
  const active = detail("resume");
  const views = active.items.map((entry) => itemView(entry, active));
  assert.deepEqual(views.map((view) => [view.action, view.locked]), [["play", false], ["document", false], ["assessment", false], ["answers", false]]);
  const locked = detail("locked", { access: { status: "active", expiresAt: null }, lockReason: "lesson_order", blocker: { lessonId: null, title: null } });
  assert.deepEqual(locked.items.map((entry) => itemView(entry, locked).locked), [true, false, false, false], "the order gate is the lesson's state, not item flags");
  const unavailable = itemView(item("assessment", { available: false }), active);
  assert.equal(unavailable.locked, true);
  assert.equal(itemView(item("explanation", { progress: { completed: true, watchedSeconds: 330, durationSeconds: 332, positionSeconds: null } }), active).subtitle, "Watched · 5:32");
  assert.equal(itemView(item("explanation", { progress: { completed: false, watchedSeconds: 60, durationSeconds: 900, positionSeconds: 764 } }), active).subtitle, "Paused · 12:44");
  assert.equal(itemView(item("explanation", { progress: { completed: false, watchedSeconds: 0, durationSeconds: 428, positionSeconds: null } }), active).subtitle, "Video · 7:08");
  assert.equal(itemView(item("answer", { assessmentKind: "exam" }), active).subtitle, "Answers · Exam");
  assert.equal(duration(3723), "1:02:03");
  // Unbound actions never open anything.
  assert.equal(views.some((view) => itemHandler(view, {})), false);
  assert.equal(itemHandler(views[0]!, { play: () => {} }), true);
  assert.equal(itemHandler(views[2]!, { openAssessment: () => {} }), true);
  assert.equal(itemHandler(itemView(item("assessment", { assessmentId: null }), active), { openAssessment: () => {} }), false);
});

test("prerequisites show only while unmet, coupons and the extension only where they can apply", () => {
  const prerequisites = [
    { kind: "access", lessonId: id(1), lessonTitle: "Lesson 1", assessmentId: null, title: "Lesson 1", satisfied: true },
    { kind: "exam", lessonId: id(1), lessonTitle: "Lesson 1", assessmentId: id(50), title: "Unit test", satisfied: false },
  ] as const;
  assert.deepEqual(prerequisiteViews(detail("locked", { prerequisites, prerequisitesMet: true })), []);
  const views = prerequisiteViews(detail("locked", { prerequisites, prerequisitesMet: false }));
  assert.deepEqual(views.map((view) => [view.title, view.subtitle, view.status]), [["Lesson 1", null, "Unlocked"], ["Unit test", "Lesson 1", "Not submitted"]]);

  assert.equal(canExtend(detail("expired", { extensionAvailable: true })), true);
  assert.equal(canExtend(detail("expired", { extensionAvailable: false })), false, "already used: point to the academy");
  assert.equal(canExtend(detail("revoked", { extensionAvailable: true })), false, "no extension bypass for revoked access");
  assert.equal(canRedeemCoupon(detail("locked", { couponType: "Unit pass" })), true);
  assert.equal(canRedeemCoupon(detail("expired", { couponType: "Unit pass" })), true);
  assert.equal(canRedeemCoupon(detail("revoked", { couponType: "Unit pass" })), true);
  assert.equal(canRedeemCoupon(detail("expired", { couponType: "Unit pass", prerequisitesMet: false })), false);
  assert.equal(canExtend(detail("expired", { extensionAvailable: true, prerequisitesMet: false })), false);
  assert.equal(canRedeemCoupon(detail("locked", { couponType: null })), false);
  assert.equal(canRedeemCoupon(detail("locked", { couponType: "Unit pass", lockReason: "lesson_order" })), false);

  const watched = { completed: true, watchedSeconds: 1, durationSeconds: 1, positionSeconds: null };
  const play = primaryPlay(detail("resume", { items: [item("explanation", { progress: watched }), item("explanation", { id: id(48) }), item("document")] }));
  assert.deepEqual([play?.item.id, play?.label], [id(48), "Resume"], "the first unfinished video");
  assert.equal(primaryPlay(detail("completed", { items: [item("explanation", { progress: watched })] }))?.label, "Watch again");
  assert.equal(primaryPlay(detail("locked")), null);
  assert.equal(primaryPlay(detail("start", { items: [item("document")] })), null);
  assert.deepEqual(unavailableStatus("suspended", "Newton"), { tone: "danger", title: "Online access suspended", message: "Contact Newton to restore access." });
  assert.equal(unavailableStatus("unavailable", "Newton").title, LESSONS_MESSAGES.unavailable);
});

// ---------------------------------------------------------------------------------------------------------
// Unit model

test("the first visit opens the server's expand and the Continue path, then scrolls to the Continue lesson", async () => {
  const { model, unitCalls } = unitHarness();
  model.start();
  assert.equal(model.phase, "loading");
  assert.deepEqual(unitCalls[0]!.call, { scope: unitCalls[0]!.call.scope, academyId: A, unitId: U, show: "mine", signal: unitCalls[0]!.call.signal });
  unitCalls[0]!.answer({ ok: true, value: unitPage() });
  await flush();
  assert.equal(model.phase, "ready");
  assert.deepEqual([...model.expanded].sort(), [S2, S3].sort());
  assert.deepEqual(model.restore, { kind: "lesson", lessonId: id(4) });
});

test("the student's own expansion and scroll are kept across refreshes and restored on a later visit", async () => {
  const scope = new AccountScope("student-1");
  const memory = new UnitMemory(scope);
  const first = unitHarness(memory, scope);
  first.model.start();
  first.unitCalls[0]!.answer({ ok: true, value: unitPage() });
  await flush();
  first.model.toggle(S2);
  first.model.toggle(S1);
  first.model.saveOffset(320);
  first.model.refresh();
  assert.equal(first.model.refreshing, true);
  first.unitCalls[1]!.answer({ ok: true, value: unitPage({ expand: [S3] }) });
  await flush();
  assert.deepEqual([...first.model.expanded].sort(), [S1, S3].sort(), "a refresh keeps the student's expansion");
  first.model.dispose();

  const again = unitHarness(memory, scope);
  again.model.start();
  again.unitCalls[0]!.answer({ ok: true, value: unitPage() });
  await flush();
  assert.deepEqual([...again.model.expanded].sort(), [S1, S3].sort());
  assert.deepEqual(again.model.restore, { kind: "offset", y: 320 });
});

test("a failed refresh keeps the view; a failed first read offers retry, never an empty unit", async () => {
  const { model, unitCalls } = unitHarness();
  model.start();
  unitCalls[0]!.answer({ ok: false, error: "network" });
  await flush();
  assert.equal(model.phase, "failed");
  assert.equal(model.value, null);
  model.retry();
  unitCalls[1]!.answer({ ok: true, value: unitPage() });
  await flush();
  model.refresh();
  unitCalls[2]!.answer({ ok: false, error: "unavailable" });
  await flush();
  assert.equal(model.phase, "ready");
  assert.ok(model.value);
  assert.equal(model.refreshError, PAGE_MESSAGES.unitFailed);
});

test("404, LEARNING_UNAVAILABLE and staff accounts clear the protected unit and its remembered place", async () => {
  for (const [result, phase] of [
    [{ ok: false, error: "not_found" }, "missing"],
    [{ ok: false, error: "learning_unavailable", reason: "suspended" }, "unavailable"],
    [{ ok: false, error: "student_required" }, "blocked"],
  ] as const) {
    const scope = new AccountScope("student-1");
    const memory = new UnitMemory(scope);
    const { model, unitCalls } = unitHarness(memory, scope);
    model.start();
    unitCalls[0]!.answer({ ok: true, value: unitPage() });
    await flush();
    model.toggle(S1);
    model.refresh();
    unitCalls[1]!.answer(result);
    await flush();
    assert.equal(model.phase, phase);
    assert.equal(model.value, null);
    assert.equal(model.expanded.size, 0);
    assert.equal(memory.get(scope, UnitMemory.key(A, U, "mine")), null);
    if (phase === "unavailable") assert.equal(model.reason, "suspended");
  }
});

test("late answers never commit after a newer read, a closed page or an ended account", async () => {
  const { model, unitCalls, scope } = unitHarness();
  model.start();
  model.retry();
  unitCalls[1]!.answer({ ok: true, value: unitPage({ truncated: true }) });
  unitCalls[0]!.answer({ ok: true, value: unitPage() });
  await flush();
  assert.equal(model.value?.truncated, true, "the superseded read is discarded");
  assert.equal(unitCalls[0]!.call.signal?.aborted, true);

  model.refresh();
  model.dispose();
  unitCalls[2]!.answer({ ok: false, error: "not_found" });
  await flush();
  assert.equal(model.phase, "ready", "nothing commits after the page closed");

  const other = unitHarness(undefined, scope);
  other.model.start();
  scope.end();
  other.unitCalls[0]!.answer({ ok: true, value: unitPage() });
  await flush();
  assert.equal(other.model.value, null, "nothing commits after the account ended");
});

test("Home's context: a lost or restricted academy clears the page at once; Home refreshes refresh in place", async () => {
  const { model, unitCalls } = unitHarness();
  model.start();
  model.setContext({ academy: academy(), known: true, refreshCount: 0 });
  unitCalls[0]!.answer({ ok: true, value: unitPage() });
  await flush();
  model.setContext({ academy: academy(), known: true, refreshCount: 1 });
  assert.equal(unitCalls.length, 2);
  assert.equal(model.refreshing, true);
  unitCalls[1]!.answer({ ok: true, value: unitPage() });
  await flush();

  model.refresh();
  model.setContext({ academy: academy("suspended"), known: true, refreshCount: 1 });
  assert.deepEqual([model.phase, model.value, model.reason], ["unavailable", null, "suspended"]);
  unitCalls[2]!.answer({ ok: true, value: unitPage() });
  await flush();
  assert.equal(model.value, null, "the read in flight can't bring the unit back");
  model.retry();
  assert.equal(unitCalls.length, 3, "no read while the academy is restricted");

  model.setContext({ academy: academy(), known: true, refreshCount: 1 });
  assert.equal(model.phase, "loading");
  unitCalls[3]!.answer({ ok: true, value: unitPage() });
  await flush();
  assert.equal(model.phase, "ready");

  model.setContext({ academy: undefined, known: true, refreshCount: 1 });
  assert.deepEqual([model.phase, model.value, model.error], ["missing", null, LESSONS_MESSAGES.notConnected]);
});

// ---------------------------------------------------------------------------------------------------------
// Lesson model

test("the lesson page reads its own academy and lesson, reloads in place for later flows and clears on 404", async () => {
  const { service, lessonCalls } = scripted();
  const scope = new AccountScope("student-1");
  const model = new LessonModel({ service, scope, academyId: A, lessonId: id(4) });
  model.start();
  assert.deepEqual([lessonCalls[0]!.call.academyId, lessonCalls[0]!.call.lessonId], [A, id(4)]);
  lessonCalls[0]!.answer({ ok: true, value: lessonPage() });
  await flush();
  assert.equal(model.phase, "ready");
  model.reload();
  assert.equal(model.refreshing, true, "a later flow's reload keeps the view");
  lessonCalls[1]!.answer({ ok: true, value: lessonPage(detail("completed")) });
  await flush();
  assert.equal(model.value?.lesson.state, "completed");
  model.refresh();
  lessonCalls[2]!.answer({ ok: false, error: "not_found" });
  await flush();
  assert.deepEqual([model.phase, model.value], ["missing", null]);
  model.dispose();
  model.reload();
  assert.equal(lessonCalls.length, 3, "a closed page never reads again");
});

test("an unauthenticated or cancelled answer commits nothing (the session signs out)", async () => {
  const { service, lessonCalls } = scripted();
  const model = new LessonModel({ service, scope: new AccountScope("student-1"), academyId: A, lessonId: id(4) });
  model.start();
  lessonCalls[0]!.answer({ ok: false, error: "unauthenticated" });
  await flush();
  assert.equal(model.phase, "loading");
  assert.equal(model.error, null);
});

test("only eligible adjacent explanations can auto-advance, earned answers always require a tap", () => {
  const page = detail("resume");
  assert.deepEqual(page.items.map((row) => mediaNeighbor(page, row)?.kind), ["video", "other", undefined, "other"]);
  const expired = detail("expired");
  assert.deepEqual(expired.items.map((row) => mediaNeighbor(expired, row)?.kind), [undefined, undefined, undefined, "other"]);
  assert.equal(mediaNeighbor(page, item("answer", { available: false })), null);
  assert.equal(mediaNeighbor(page, undefined), null);
});

test("an academy refusal invalidates the shell, while a missing lesson only clears that page", async () => {
  for (const error of ["learning_unavailable", "student_required", "not_found"] as const) {
    const { service, lessonCalls } = scripted();
    let invalidations = 0;
    const model = new LessonModel({ service, scope: new AccountScope("student"), academyId: A, lessonId: id(4), onAccessLost: () => invalidations++ });
    model.start();
    lessonCalls[0]!.answer({ ok: false, error });
    await flush();
    assert.equal(model.value, null);
    assert.equal(invalidations, error === "not_found" ? 0 : 1);
  }
});
