import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { ApiClient } from "./client.ts";
import { ApiLessonsService, decodeLessonPage, decodeLessonRow, decodeLibrary, decodeUnitPage } from "./studentLessons.ts";

const ORIGIN = "https://learn.edra.example";
const NEWTON = "8f1d2c3b-1111-4222-8333-444455556666";
const ATLAS = "9f1d2c3b-1111-4222-8333-444455556666";
const UNIT = "0b7a4e1c-2222-4333-8444-555566667777";
const LESSON = "1b7a4e1c-2222-4333-8444-555566667777";
const BLOCKER = "2b7a4e1c-2222-4333-8444-555566667777";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const failure = (status: number, code: string, details?: unknown) => json(status, { error: { code, message: "Server message", request_id: "req", details } });

const unit = {
  kind: "unit",
  id: UNIT,
  title: "Circular motion",
  artwork: { id: "physics/orbit", color: null },
  lessons: { completed: 3, total: 8, upcoming: 0 },
  continue_lesson_id: LESSON,
};
const row = {
  kind: "lesson",
  id: LESSON,
  title: "Measuring g",
  state: "resume",
  lock_reason: null,
  blocker: null,
  access: { status: "active", expires_at: "2027-01-10T10:00:00.000Z" },
  progress: { completed: 1, total: 3 },
  published_at: "2026-11-02T08:00:00.000Z",
  scheduled_for: null,
  artwork: { id: "physics/ac-oscillator", color: "#2f6fe0" },
  continue: true,
};
const newton = { id: NEWTON, name: "Newton Academy", slug: "newton", access: "active", status: "ok", artwork: null, truncated: false, entries: [unit, row] };
const atlas = { id: ATLAS, name: "Atlas English", slug: "atlas", access: "suspended", status: "unavailable", artwork: null, truncated: false, entries: [] };

function harness(replies: (Response | "lost")[]) {
  const requests: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
  const api = new ApiClient({
    origin: ORIGIN,
    auth: { accessToken: async () => "bearer-token" },
    newId: () => "id",
    fetch: async (url, init) => {
      requests.push({ url, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body });
      const reply = replies.length > 1 ? replies.shift()! : replies[0]!;
      if (reply === "lost") throw new TypeError("Network request failed");
      return reply;
    },
  });
  return { service: new ApiLessonsService(api), requests, scope: new AccountScope("user-1") };
}

test("My lessons for All academies sends no scope or academy, with the bearer alone, and decodes in order", async () => {
  const { service, requests, scope } = harness([json(200, { scope: "mine", academies: [newton, atlas] })]);
  const result = await service.library({ scope, show: "mine" });
  assert.equal(requests.length, 1);
  assert.equal(requests[0]!.url, `${ORIGIN}/api/v1/student/lessons`);
  assert.equal(requests[0]!.method, "GET");
  assert.equal(requests[0]!.body, undefined);
  assert.equal(requests[0]!.headers.Authorization, "Bearer bearer-token");
  assert.ok(result.ok);
  assert.deepEqual(result.value.academies.map((group) => group.id), [NEWTON, ATLAS]);
  const [first, second] = result.value.academies;
  assert.deepEqual(first!.entries[0], {
    kind: "unit",
    id: UNIT,
    title: "Circular motion",
    artwork: { id: "physics/orbit", color: null },
    lessons: { completed: 3, total: 8, upcoming: 0 },
    continueLessonId: LESSON,
  });
  assert.deepEqual(first!.entries[1], {
    kind: "lesson",
    id: LESSON,
    title: "Measuring g",
    state: "resume",
    lockReason: null,
    blocker: null,
    access: { status: "active", expiresAt: "2027-01-10T10:00:00.000Z" },
    progress: { completed: 1, total: 3 },
    publishedAt: "2026-11-02T08:00:00.000Z",
    scheduledFor: null,
    // An id the app doesn't bundle is kept; the view shows the built-in fallback.
    artwork: { id: "physics/ac-oscillator", color: "#2f6fe0" },
    continue: true,
  });
  assert.equal(second!.status, "unavailable");
  assert.equal(second!.access, "suspended");
});

test("Show all and a selected academy are sent as query parameters", async () => {
  const { service, requests, scope } = harness([json(200, { scope: "all", academies: [newton] })]);
  const result = await service.library({ scope, show: "all", academyId: NEWTON });
  assert.ok(result.ok);
  assert.equal(requests[0]!.url, `${ORIGIN}/api/v1/student/lessons?show=all&academy_id=${NEWTON}`);
});

test("a malformed academy id is never sent", async () => {
  const { service, requests, scope } = harness([json(200, { scope: "mine", academies: [] })]);
  assert.deepEqual(await service.library({ scope, show: "mine", academyId: "" }), { ok: false, error: "not_connected" });
  assert.deepEqual(await service.library({ scope, show: "mine", academyId: "../ids" }), { ok: false, error: "not_connected" });
  assert.equal(requests.length, 0);
});

test("strict decoding rejects answers for another scope or academy, duplicates and unknown kinds", () => {
  assert.throws(() => decodeLibrary({ scope: "all", academies: [] }, { show: "mine" }), /scope/);
  assert.throws(() => decodeLibrary({ scope: "mine", academies: [] }, { show: "mine", academyId: NEWTON }), /another academy/);
  assert.throws(() => decodeLibrary({ scope: "mine", academies: [atlas] }, { show: "mine", academyId: NEWTON }), /another academy/);
  assert.throws(() => decodeLibrary({ scope: "mine", academies: [newton, newton] }, { show: "mine" }), /duplicate/);
  assert.throws(() => decodeLibrary({ scope: "mine", academies: [{ ...newton, entries: [{ ...unit, kind: "section" }] }] }, { show: "mine" }), /kind/);
  assert.throws(() => decodeLibrary({ scope: "mine", academies: [{ ...newton, entries: [unit, unit] }] }, { show: "mine" }), /duplicate/);
  assert.throws(() => decodeLibrary({ scope: "mine", academies: [{ ...newton, status: "partial" }] }, { show: "mine" }));
  assert.throws(() => decodeLibrary({ scope: "mine", academies: [{ ...newton, truncated: "no" }] }, { show: "mine" }), /boolean/);
  assert.throws(() => decodeLibrary({ scope: "mine", academies: [{ ...newton, entries: [{ ...unit, lessons: { completed: 9, total: 8, upcoming: 0 } }] }] }, { show: "mine" }));
  assert.throws(() => decodeLibrary({ scope: "mine", academies: [{ ...newton, artwork: { id: "x", color: "#ZZZZZZ" } }] }, { show: "mine" }));
});

test("entries of an unreadable or failed academy are never kept", () => {
  const library = decodeLibrary({ scope: "mine", academies: [{ ...newton, status: "unavailable" }, { ...newton, id: ATLAS, status: "failed" }] }, { show: "mine" });
  assert.deepEqual(library.academies.map((group) => group.entries.length), [0, 0]);
});

test("lesson rows enforce the contract's state invariants", () => {
  const locked = { ...row, state: "locked", lock_reason: "lesson_order", blocker: { lesson_id: BLOCKER, title: "Lab safety" } };
  assert.deepEqual(decodeLessonRow(locked).blocker, { lessonId: BLOCKER, title: "Lab safety" });
  // An invisible blocker has null fields.
  assert.deepEqual(decodeLessonRow({ ...locked, blocker: { lesson_id: null, title: null } }).blocker, { lessonId: null, title: null });
  assert.throws(() => decodeLessonRow({ ...row, state: "locked" }), /lock reason/);
  assert.throws(() => decodeLessonRow({ ...row, lock_reason: "access" }), /lock reason/);
  assert.throws(() => decodeLessonRow({ ...locked, lock_reason: "access" }), /blocker/);
  assert.throws(() => decodeLessonRow({ ...row, access: null }), /state shape/);
  const upcoming = { ...row, state: "upcoming", access: null, progress: null, published_at: null, scheduled_for: "2026-12-22T14:00:00.000Z", continue: false };
  assert.equal(decodeLessonRow(upcoming).scheduledFor, "2026-12-22T14:00:00.000Z");
  assert.throws(() => decodeLessonRow({ ...upcoming, scheduled_for: null }), /state shape/);
  assert.throws(() => decodeLessonRow({ ...upcoming, progress: { completed: 0, total: 1 } }), /state shape/);
  assert.throws(() => decodeLessonRow({ ...row, state: "watched" }));
  assert.throws(() => decodeLessonRow({ ...row, continue: undefined }), /boolean/);
  const { continue: _omitted, ...withoutContinue } = row;
  assert.throws(() => decodeLessonRow(withoutContinue), /continue expected/);
  assert.throws(() => decodeLessonRow({ ...row, progress: { completed: 4, total: 3 } }));
});

test("failures map by status and code, never by message", async () => {
  const cases: [Response | "lost", string][] = [
    [failure(404, "NOT_FOUND"), "not_connected"],
    [failure(403, "STUDENT_ACCOUNT_REQUIRED"), "student_required"],
    [failure(429, "THROTTLED"), "rate_limited"],
    [failure(503, "SERVICE_UNAVAILABLE"), "unavailable"],
    [failure(400, "INVALID_REQUEST"), "unavailable"],
    [json(200, { scope: "mine", academies: [{ ...newton, entries: [{ kind: "video" }] }] }), "unavailable"],
    ["lost", "network"],
  ];
  for (const [reply, error] of cases) {
    const { service, scope } = harness([reply]);
    assert.deepEqual(await service.library({ scope, show: "mine" }), { ok: false, error }, error);
  }
});

test("401 refreshes once and then reports unauthenticated", async () => {
  const { service, requests, scope } = harness([failure(401, "UNAUTHENTICATED"), failure(401, "UNAUTHENTICATED")]);
  assert.deepEqual(await service.library({ scope, show: "mine" }), { ok: false, error: "unauthenticated" });
  assert.equal(requests.length, 2);
});

test("an ended account scope cancels the read", async () => {
  const { service, requests, scope } = harness([json(200, { scope: "mine", academies: [newton] })]);
  scope.end();
  assert.deepEqual(await service.library({ scope, show: "mine" }), { ok: false, error: "cancelled" });
  assert.equal(requests.length, 0);
});

// ---------------------------------------------------------------------------------------------------------
// Unit page and lesson detail

const SECTION = "3b7a4e1c-2222-4333-8444-555566667777";
const NESTED = "4b7a4e1c-2222-4333-8444-555566667777";
const ITEM = "5b7a4e1c-2222-4333-8444-555566667777";
const EXAM = "6b7a4e1c-2222-4333-8444-555566667777";
const NEXT = "7b7a4e1c-2222-4333-8444-555566667777";

const counts = { completed: 1, total: 3, upcoming: 0 };
const section = { kind: "section", id: SECTION, title: "Centripetal motion", artwork: null, lessons: counts, children: [row] };
const unitPage = {
  scope: "mine",
  academy: { id: NEWTON, name: "Newton Academy", slug: "newton", access: "active", artwork: { id: "physics/orbit", color: null } },
  truncated: false,
  unit,
  expand: [SECTION],
  children: [{ ...section, children: [{ ...section, id: NESTED, title: "Nested", children: [] }, row] }],
};

const item = (kind: string, extra: Record<string, unknown> = {}) => ({
  id: ITEM,
  kind,
  title: "Direction of velocity",
  available: true,
  assessment_kind: null,
  assessment_id: null,
  progress: { completed: true, watched_seconds: 300, duration_seconds: 332, position_seconds: null },
  ...extra,
});
const detail = {
  id: LESSON,
  title: "Centripetal acceleration",
  description: "",
  state: "resume",
  lock_reason: null,
  blocker: null,
  access: { status: "active", expires_at: "2027-01-10T10:00:00.000Z" },
  access_days: 14,
  extension_available: true,
  coupon_type: null,
  prerequisites_met: true,
  prerequisites: [],
  progress: { completed: 1, total: 4 },
  items: [item("explanation"), item("assessment", { id: EXAM, assessment_kind: "exam", assessment_id: EXAM, progress: null })],
};
const lessonPage = {
  academy: { id: NEWTON, name: "Newton Academy", slug: "newton", access: "active" },
  lesson: detail,
  place: { path: [{ id: UNIT, title: "Circular motion" }, { id: SECTION, title: "Centripetal motion" }], next: { id: NEXT, title: "Centripetal force" } },
};

test("a unit is read for the owning academy in the library's scope, and its tree decodes in order", async () => {
  const { service, requests, scope } = harness([json(200, { ...unitPage, scope: "all" })]);
  const result = await service.unit({ scope, academyId: NEWTON, unitId: UNIT, show: "all" });
  assert.equal(requests[0]!.url, `${ORIGIN}/api/v1/student/academies/${NEWTON}/units/${UNIT}?show=all`);
  assert.equal(requests[0]!.headers.Authorization, "Bearer bearer-token");
  assert.ok(result.ok);
  assert.deepEqual(result.value.expand, [SECTION]);
  const [top] = result.value.children;
  assert.equal(top!.kind, "section");
  assert.deepEqual(top!.kind === "section" ? top.children.map((node) => node.kind) : [], ["section", "lesson"]);
  assert.equal(result.value.academy.name, "Newton Academy");

  const mine = harness([json(200, unitPage)]);
  await mine.service.unit({ scope: mine.scope, academyId: NEWTON, unitId: UNIT, show: "mine" });
  assert.equal(mine.requests[0]!.url, `${ORIGIN}/api/v1/student/academies/${NEWTON}/units/${UNIT}`);
});

test("unit pages reject another scope, academy or unit, duplicate nodes and unknown kinds", () => {
  const request = { academyId: NEWTON, unitId: UNIT, show: "mine" } as const;
  assert.ok(decodeUnitPage(unitPage, request));
  assert.throws(() => decodeUnitPage({ ...unitPage, scope: "all" }, request), /scope/);
  assert.throws(() => decodeUnitPage(unitPage, { ...request, academyId: ATLAS }), /another academy/);
  assert.throws(() => decodeUnitPage(unitPage, { ...request, unitId: SECTION }), /another unit/);
  assert.throws(() => decodeUnitPage({ ...unitPage, children: [row, row] }, request), /duplicate/);
  assert.throws(() => decodeUnitPage({ ...unitPage, children: [{ ...section, id: UNIT }] }, request), /duplicate/);
  assert.throws(() => decodeUnitPage({ ...unitPage, children: [{ ...unit }] }, request), /kind/);
  assert.throws(() => decodeUnitPage({ ...unitPage, expand: ["../x"] }, request));
});

test("lesson detail decodes items in order, its place and access, and enforces its invariants", async () => {
  const { service, requests, scope } = harness([json(200, lessonPage)]);
  const result = await service.lesson({ scope, academyId: NEWTON, lessonId: LESSON });
  assert.equal(requests[0]!.url, `${ORIGIN}/api/v1/student/academies/${NEWTON}/lessons/${LESSON}`);
  assert.ok(result.ok);
  const { lesson, place } = result.value;
  assert.deepEqual(lesson.items.map((entry) => entry.kind), ["explanation", "assessment"]);
  assert.deepEqual(lesson.items[0]!.progress, { completed: true, watchedSeconds: 300, durationSeconds: 332, positionSeconds: null });
  assert.equal(lesson.items[1]!.assessmentKind, "exam");
  assert.deepEqual(place.next, { id: NEXT, title: "Centripetal force" });
  assert.equal(lesson.extensionAvailable, true);

  const request = { academyId: NEWTON, lessonId: LESSON };
  const withLesson = (patch: Record<string, unknown>) => ({ ...lessonPage, lesson: { ...detail, ...patch } });
  assert.throws(() => decodeLessonPage(lessonPage, { ...request, academyId: ATLAS }), /another academy/);
  assert.throws(() => decodeLessonPage(lessonPage, { ...request, lessonId: NEXT }), /another lesson/);
  assert.throws(() => decodeLessonPage(withLesson({ state: "upcoming" }), request), /upcoming/);
  assert.throws(() => decodeLessonPage(withLesson({ state: "locked" }), request), /lock reason/);
  assert.throws(() => decodeLessonPage(withLesson({ blocker: { lesson_id: null, title: null } }), request), /blocker/);
  assert.throws(() => decodeLessonPage(withLesson({ access: null }), request));
  assert.throws(() => decodeLessonPage(withLesson({ access_days: 0 }), request), /access days/);
  assert.throws(() => decodeLessonPage(withLesson({ items: [item("explanation", { assessment_kind: "exam" })] }), request), /assessment on material/);
  assert.throws(() => decodeLessonPage(withLesson({ items: [item("video")] }), request));
  assert.throws(() => decodeLessonPage(withLesson({ items: [item("explanation"), item("document")] }), request), /duplicate/);
  assert.throws(() => decodeLessonPage(withLesson({ items: [item("explanation", { progress: { completed: true, watched_seconds: -1, duration_seconds: null, position_seconds: null } })] }), request), /seconds/);
  // Never a playback id or link in what the app keeps.
  assert.equal(JSON.stringify(decodeLessonPage(withLesson({ items: [item("document", { playback_id: "p", url: "https://x" })] }), request)).includes("https://x"), false);
});

test("unit and lesson failures map 404 to not found and LEARNING_UNAVAILABLE to its reason", async () => {
  const cases: [() => Response | "lost", Record<string, unknown>][] = [
    [() => failure(404, "NOT_FOUND"), { ok: false, error: "not_found" }],
    [() => failure(403, "LEARNING_UNAVAILABLE", { reason: "suspended" }), { ok: false, error: "learning_unavailable", reason: "suspended" }],
    [() => failure(403, "LEARNING_UNAVAILABLE", { reason: "no_current_year" }), { ok: false, error: "learning_unavailable", reason: "no_current_year" }],
    [() => failure(403, "LEARNING_UNAVAILABLE"), { ok: false, error: "learning_unavailable", reason: "unavailable" }],
    [() => failure(403, "STUDENT_ACCOUNT_REQUIRED"), { ok: false, error: "student_required" }],
    [() => failure(429, "THROTTLED"), { ok: false, error: "rate_limited" }],
    [() => failure(503, "SERVICE_UNAVAILABLE"), { ok: false, error: "unavailable" }],
    [() => "lost", { ok: false, error: "network" }],
  ];
  for (const [reply, expected] of cases) {
    const unitRead = harness([reply()]);
    assert.deepEqual(await unitRead.service.unit({ scope: unitRead.scope, academyId: NEWTON, unitId: UNIT, show: "mine" }), expected);
    const lessonRead = harness([reply()]);
    assert.deepEqual(await lessonRead.service.lesson({ scope: lessonRead.scope, academyId: NEWTON, lessonId: LESSON }), expected);
  }
});

test("malformed ids are never sent, and an ended account reads nothing", async () => {
  const { service, requests, scope } = harness([json(200, unitPage)]);
  assert.deepEqual(await service.unit({ scope, academyId: "../ids", unitId: UNIT, show: "mine" }), { ok: false, error: "not_found" });
  assert.deepEqual(await service.lesson({ scope, academyId: NEWTON, lessonId: "x/../y" }), { ok: false, error: "not_found" });
  assert.equal(requests.length, 0);
  scope.end();
  assert.deepEqual(await service.unit({ scope, academyId: NEWTON, unitId: UNIT, show: "mine" }), { ok: false, error: "cancelled" });
  assert.equal(requests.length, 0);
});
