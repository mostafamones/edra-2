import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { ApiClient } from "./client.ts";
import { ApiLessonsService, decodeLessonRow, decodeLibrary } from "./studentLessons.ts";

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
