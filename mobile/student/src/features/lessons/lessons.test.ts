import assert from "node:assert/strict";
import { test } from "node:test";

import type { LessonRow, LessonsResult, LessonsService, Library, LibraryAcademy, LibraryCall } from "../../api/studentLessons.ts";
import { AccountScope } from "../../core/scope.ts";
import { deferred, flush } from "../registration/testSupport.ts";
import { ALL_ACADEMIES, academySelection } from "../home/selection.ts";
import { academyDateTime, canOpenLesson, groupBody, lessonStatus, lessonTarget, unitProgress, unitTarget } from "./library.ts";
import { LessonsModel } from "./lessonsModel.ts";
import { LESSONS_MESSAGES } from "./messages.ts";

const A = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789a1";
const B = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789b2";
const L = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789c3";

const row = (state: LessonRow["state"], extra: Partial<LessonRow> = {}): LessonRow => ({
  kind: "lesson",
  id: L,
  title: "Measuring g",
  state,
  lockReason: state === "locked" ? "access" : null,
  blocker: null,
  access: state === "upcoming" ? null : { status: "active", expiresAt: null },
  progress: state === "upcoming" ? null : { completed: 1, total: 3 },
  publishedAt: null,
  scheduledFor: null,
  artwork: null,
  continue: false,
  ...extra,
});

const group = (id: string, extra: Partial<LibraryAcademy> = {}): LibraryAcademy => ({
  id,
  name: id === A ? "Newton" : "Atlas",
  slug: "s",
  access: "active",
  status: "ok",
  artwork: null,
  truncated: false,
  entries: [row("start")],
  ...extra,
});

const library = (show: "mine" | "all", ...academies: LibraryAcademy[]): LessonsResult<Library> => ({ ok: true, value: { scope: show, academies } });

// ---------------------------------------------------------------------------------------------------------
// Presentation

test("unit progress follows the scope's counts and names upcoming lessons only when present", () => {
  assert.deepEqual(unitProgress({ completed: 3, total: 8, upcoming: 0 }), { label: "3 of 8 lessons complete", fraction: 3 / 8 });
  assert.deepEqual(unitProgress({ completed: 4, total: 4, upcoming: 0 }), { label: "Completed · 4 lessons", fraction: 1 });
  assert.deepEqual(unitProgress({ completed: 0, total: 1, upcoming: 2 }), { label: "0 of 1 lesson complete · 2 upcoming lessons", fraction: 0 });
  assert.deepEqual(unitProgress({ completed: 0, total: 0, upcoming: 1 }), { label: "1 upcoming lesson", fraction: null });
  assert.deepEqual(unitProgress({ completed: 0, total: 0, upcoming: 0 }), { label: "0 lessons", fraction: null });
});

test("lesson states read distinctly, with text and an icon, never colour alone", () => {
  assert.equal(lessonStatus(row("completed"), "Newton").label, "Watched");
  assert.deepEqual(lessonStatus(row("resume"), "Newton"), { label: "Resume", tone: "info", icon: "play", detail: "1 of 3 complete" });
  assert.equal(lessonStatus(row("start"), "Newton").label, "Start");
  assert.deepEqual(lessonStatus(row("locked"), "Newton"), { label: "Locked", tone: "neutral", icon: "lock-password", detail: null });
  const ordered = row("locked", { lockReason: "lesson_order", blocker: { lessonId: L, title: "Lab safety" } });
  assert.equal(lessonStatus(ordered, "Newton").detail, "After Lab safety");
  const hidden = row("locked", { lockReason: "lesson_order", blocker: { lessonId: null, title: null } });
  assert.equal(lessonStatus(hidden, "Newton").detail, "After an earlier lesson");
  const expired = row("expired", { access: { status: "expired", expiresAt: "2026-12-03T23:30:00.000Z" } });
  // 23:30 UTC is already 4 December in Cairo.
  assert.deepEqual(lessonStatus(expired, "Newton", "en-GB"), { label: "Expired", tone: "warning", icon: "clock-01", detail: "Access ended 4 Dec" });
  assert.deepEqual(lessonStatus(row("revoked"), "Newton"), { label: "Revoked", tone: "danger", icon: "alert-circle", detail: "Contact Newton" });
  const upcoming = row("upcoming", { scheduledFor: "2026-12-22T14:00:00.000Z" });
  assert.equal(lessonStatus(upcoming, "Newton", "en-GB").detail, `Opens ${academyDateTime("2026-12-22T14:00:00.000Z", "en-GB")}`);
  assert.match(academyDateTime("2026-12-22T14:00:00.000Z", "en-GB"), /16:00|4:00/, "shown in Africa/Cairo");
  // Progress never makes an expired or revoked lesson read as watched.
  assert.notEqual(lessonStatus(row("expired", { progress: { completed: 3, total: 3 } }), "Newton").label, "Watched");
});

test("only published lessons open, and targets always carry the owning academy and the library's scope", () => {
  assert.equal(canOpenLesson(row("upcoming", { scheduledFor: "2026-12-22T14:00:00.000Z" })), false);
  for (const state of ["completed", "resume", "start", "locked", "expired", "revoked"] as const) assert.equal(canOpenLesson(row(state)), true);
  assert.deepEqual(unitTarget(A, { id: L, title: "Unit" }, "all"), { academyId: A, unitId: L, show: "all", title: "Unit" });
  assert.deepEqual(lessonTarget(B, { id: L, title: "Lesson" }), { academyId: B, lessonId: L, title: "Lesson" });
});

test("a group shows entries, an empty scope with Show all, its access state or its own retry", () => {
  assert.deepEqual(groupBody(group(A), "mine"), { kind: "entries", entries: group(A).entries, truncated: false });
  assert.deepEqual(groupBody(group(A, { entries: [] }), "mine"), { kind: "empty", title: LESSONS_MESSAGES.emptyMine, broaden: true });
  assert.deepEqual(groupBody(group(A, { entries: [] }), "all"), { kind: "empty", title: LESSONS_MESSAGES.emptyAll, broaden: false });
  assert.deepEqual(groupBody(group(A, { status: "unavailable", access: "suspended", entries: [] }), "mine"), {
    kind: "unavailable",
    tone: "danger",
    title: "Online access suspended",
    message: "Contact Newton to restore access.",
  });
  assert.equal((groupBody(group(A, { status: "unavailable", access: "not_started" }), "mine") as { title: string }).title, "Classes haven’t started yet");
  assert.deepEqual(groupBody(group(A, { status: "unavailable" }), "mine"), { kind: "unavailable", tone: "info", title: LESSONS_MESSAGES.unavailable });
  assert.deepEqual(groupBody(group(A, { status: "failed", entries: [] }), "mine"), { kind: "failed", title: LESSONS_MESSAGES.academyFailed });
});

// ---------------------------------------------------------------------------------------------------------
// Model

type Reply = LessonsResult<Library> | Promise<LessonsResult<Library>>;

function harness(replies: (call: LibraryCall) => Reply, selection = ALL_ACADEMIES) {
  const calls: LibraryCall[] = [];
  const service: LessonsService = { library: async (call) => (calls.push(call), replies(call)) };
  const scope = new AccountScope("user-1");
  const model = new LessonsModel({ service, scope, selection });
  return { model, calls, scope };
}

const describe = (call: LibraryCall) => `${call.show}:${call.academyId ?? "*"}`;

test("loads All academies in My lessons, then the selected academy, dropping the previous context at once", async () => {
  const { model, calls } = harness((call) => library(call.show, ...(call.academyId ? [group(call.academyId)] : [group(A), group(B)])));
  model.start();
  model.setContext(ALL_ACADEMIES, 0);
  assert.equal(model.phase, "loading");
  await flush();
  assert.equal(model.phase, "ready");
  assert.deepEqual(model.groups.map((g) => g.id), [A, B]);
  model.setContext(academySelection(B), 0);
  assert.equal(model.phase, "loading");
  assert.equal(model.groups.length, 0, "nothing from the previous context stays");
  await flush();
  assert.deepEqual(calls.map(describe), ["mine:*", "mine:" + B]);
  assert.deepEqual(model.groups.map((g) => g.id), [B]);
});

test("Show all reloads in the new scope and is kept across selections", async () => {
  const { model, calls } = harness((call) => library(call.show, group(A)));
  model.start();
  await flush();
  model.setShow("all");
  assert.equal(model.phase, "loading");
  await flush();
  model.setContext(academySelection(A), 0);
  await flush();
  assert.deepEqual(calls.map(describe), ["mine:*", "all:*", "all:" + A]);
  assert.equal(model.show, "all");
});

test("a late answer for an earlier scope or selection never commits", async () => {
  const first = deferred<LessonsResult<Library>>();
  const { model, calls } = harness((call): Reply => (call.show === "mine" ? first.promise : library("all", group(B))));
  model.start();
  model.setShow("all");
  await flush();
  assert.deepEqual(model.groups.map((g) => g.id), [B]);
  first.resolve(library("mine", group(A)));
  await flush();
  assert.deepEqual(model.groups.map((g) => g.id), [B]);
  assert.equal(calls[0]!.signal?.aborted, true, "the superseded request is cancelled");
});

test("a failed academy retries alone while the others stay, and a refresh supersedes the retry", async () => {
  let reads = 0;
  const { model, calls } = harness((call) => {
    reads += 1;
    if (call.academyId) return library(call.show, group(B, { entries: [row("completed")] }));
    return library(call.show, group(A), group(B, { status: "failed", entries: [] }));
  });
  model.start();
  await flush();
  assert.equal(model.groups[1]!.status, "failed");
  model.retryAcademy(A);
  assert.equal(model.retrying.size, 0, "only a failed academy retries");
  model.retryAcademy(B);
  assert.ok(model.retrying.has(B));
  await flush();
  assert.deepEqual(calls.map(describe), ["mine:*", "mine:" + B]);
  assert.deepEqual(model.groups.map((g) => [g.id, g.status]), [[A, "ok"], [B, "ok"]]);
  assert.equal(model.retrying.size, 0);
  assert.equal(reads, 2);
});

test("a per-academy retry that answers without the academy removes it", async () => {
  const { model } = harness((call) => (call.academyId ? library(call.show) : library(call.show, group(A), group(B, { status: "failed", entries: [] }))));
  model.start();
  await flush();
  model.retryAcademy(B);
  await flush();
  assert.deepEqual(model.groups.map((g) => g.id), [A]);
});

test("pull to refresh keeps the view; a failure warns inline and the view stays", async () => {
  let reads = 0;
  const { model } = harness((call) => (++reads === 2 ? { ok: false, error: "network" } : library(call.show, group(A))));
  model.start();
  await flush();
  model.refresh();
  assert.equal(model.refreshing, true);
  assert.equal(model.phase, "ready");
  assert.equal(model.groups.length, 1, "the current view stays while refreshing");
  await flush();
  assert.equal(model.refreshing, false);
  assert.equal(model.refreshError, LESSONS_MESSAGES.network);
  assert.equal(model.groups.length, 1);
  model.refresh();
  await flush();
  assert.equal(model.refreshError, null);
});

test("Home's refresh count refreshes in place; the first context only records it", async () => {
  const { model, calls } = harness((call) => library(call.show, group(A)));
  model.start();
  model.setContext(ALL_ACADEMIES, 3);
  await flush();
  model.setContext(ALL_ACADEMIES, 3);
  assert.equal(calls.length, 1);
  model.setContext(ALL_ACADEMIES, 4);
  assert.equal(model.refreshing, true);
  await flush();
  assert.equal(calls.length, 2);
});

test("an academy that is no longer connected clears the shown lessons on refresh", async () => {
  let reads = 0;
  const { model } = harness((call) => (++reads === 2 ? { ok: false, error: "not_connected" } : library(call.show, group(A))), academySelection(A));
  model.start();
  await flush();
  model.refresh();
  await flush();
  assert.equal(model.phase, "failed");
  assert.equal(model.groups.length, 0);
  assert.equal(model.error, LESSONS_MESSAGES.notConnected);
  let reloads = 0;
  model.retry(() => reloads++);
  assert.equal(reloads, 1);
  assert.equal(reads, 2, "retry refreshes the shell instead of requesting the disconnected academy again");
});

test("an initial failure offers a retry without a false empty state", async () => {
  let reads = 0;
  const { model } = harness((call) => (++reads === 1 ? { ok: false, error: "unavailable" } : library(call.show, group(A))));
  model.start();
  await flush();
  assert.equal(model.phase, "failed");
  assert.equal(model.error, LESSONS_MESSAGES.loadFailed);
  assert.equal(model.groups.length, 0);
  model.retry();
  await flush();
  assert.equal(model.phase, "ready");
});

test("a staff account is blocked and cleared", async () => {
  let reads = 0;
  const { model } = harness((call) => (++reads === 2 ? { ok: false, error: "student_required" } : library(call.show, group(A))));
  model.start();
  await flush();
  model.refresh();
  await flush();
  assert.equal(model.phase, "blocked");
  assert.equal(model.groups.length, 0);
  model.retry();
  model.setShow("all");
  await flush();
  assert.equal(reads, 2, "a blocked library reads nothing more");
});

test("nothing commits after the account ends or the tab closes", async () => {
  const pending = deferred<LessonsResult<Library>>();
  const { model, scope, calls } = harness(() => pending.promise);
  model.start();
  scope.end();
  pending.resolve(library("mine", group(A)));
  await flush();
  assert.equal(model.phase, "loading");
  assert.equal(model.groups.length, 0);
  model.refresh();
  model.setShow("all");
  assert.equal(calls.length, 1);

  const later = deferred<LessonsResult<Library>>();
  const second = harness(() => later.promise);
  second.model.start();
  second.model.dispose();
  assert.equal(second.calls[0]!.signal?.aborted, true);
  later.resolve(library("mine", group(A)));
  await flush();
  assert.equal(second.model.groups.length, 0);
});

test("unauthenticated and cancelled reads show nothing new (the session signs out)", async () => {
  const { model } = harness(() => ({ ok: false, error: "unauthenticated" }));
  model.start();
  await flush();
  assert.equal(model.phase, "loading");
  assert.equal(model.error, null);
});
