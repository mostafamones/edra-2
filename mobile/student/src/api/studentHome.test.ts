import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { ApiClient } from "./client.ts";
import { ApiStudentHomeService, decodeStudentHome } from "./studentHome.ts";

const ORIGIN = "https://learn.edra.example";
const A = "8f1d2c3b-1111-4222-8333-444455556666";
const B = "9f1d2c3b-1111-4222-8333-444455556666";
const id = (prefix: string) => `${prefix}f1d2c3b-1111-4222-8333-444455556666`;

/** The contract's `HomeAll` example (web/docs/api/student-home.openapi.yaml). */
function homeAll(): Record<string, unknown> {
  return {
    scope: { academy_id: null },
    date: "2026-12-15",
    time_zone: "Africa/Cairo",
    account: { name: "Mona", avatar_url: null, avatar_expires_at: null },
    notifications: { unread: 2 },
    academies: [
      { id: A, name: "Nile Physics", slug: "nile-physics", icon: "school", banner_artwork: "physics/orbit", banner_color: null, start_year: 2026, access: "active", participation_type: "in_person", has_student_code: true, allowed: { learning: true, work: true, records: true, id: true } },
      { id: B, name: "Delta Chemistry", slug: "delta-chemistry", icon: "school", banner_artwork: "chemistry/flask", banner_color: "#0f766e", start_year: 2026, access: "suspended", participation_type: "online_only", has_student_code: false, allowed: { learning: false, work: false, records: true, id: true } },
    ],
    continue_learning: [
      { academy_id: A, unit: { id: id("b"), name: "Forces", artwork: "physics/pendulum", artwork_color: null }, lesson: { id: id("c"), title: "Newton's second law" }, progress: { completed: 4, total: 9 }, last_active_at: "2026-12-14T18:20:00Z" },
    ],
    next_class: { kind: "class", academy_id: A, session_id: null, schedule_id: id("d"), title: "Group A", starts_at: "2026-12-15T15:00:00.000Z", ends_at: "2026-12-15T16:30:00.000Z", location: "Room 2", live: false },
    today: [
      { kind: "exam", academy_id: A, id: id("e"), title: "Unit 3 exam", phase: "closes", opens_at: "2026-12-12T08:00:00Z", closes_at: "2026-12-15T12:00:00Z" },
      { kind: "class", academy_id: A, session_id: null, schedule_id: id("d"), title: "Group A", starts_at: "2026-12-15T15:00:00.000Z", ends_at: "2026-12-15T16:30:00.000Z", location: "Room 2", live: false },
      { kind: "assignment_due", academy_id: A, id: id("f"), title: "Worksheet 5", due_at: "2026-12-15T19:59:00Z" },
    ],
    records: {
      results: { count: 3, latest: { academy_id: A, kind: "exam", id: id("a"), title: "Unit 2 exam", total: "17.5", max_score: "20", published_at: "2026-12-10T12:00:00Z", corrected_at: null } },
      attendance: { attended: 11, total: 12, counts: { present: 10, late: 1, absent: 1, excused: 0 }, last_class_at: "2026-12-13T15:00:00Z" },
    },
    unavailable: [],
  };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const failure = (status: number, code: string) => json(status, { error: { code, message: "Server message", request_id: "req" } });

function harness(replies: (Response | "lost")[]) {
  const requests: { url: string; headers: Record<string, string> }[] = [];
  const api = new ApiClient({
    origin: ORIGIN,
    auth: { accessToken: async () => "bearer-token" },
    newId: () => "id",
    fetch: async (url, init) => {
      requests.push({ url, headers: init.headers as Record<string, string> });
      const reply = replies.length > 1 ? replies.shift()! : replies[0]!;
      if (reply === "lost") throw new TypeError("Network request failed");
      return reply;
    },
  });
  return { service: new ApiStudentHomeService(api), requests, scope: new AccountScope("user-1") };
}

test("decodes the contract's All academies example into the typed Home", () => {
  const home = decodeStudentHome(homeAll(), null);
  assert.equal(home.academyId, null);
  assert.equal(home.timeZone, "Africa/Cairo");
  assert.deepEqual(home.account, { name: "Mona", avatarUrl: null });
  assert.equal(home.unread, 2);
  assert.deepEqual(home.academies.map((academy) => [academy.name, academy.access, academy.bannerColor]), [["Nile Physics", "active", null], ["Delta Chemistry", "suspended", "#0f766e"]]);
  assert.deepEqual(home.continueLearning[0]!.progress, { completed: 4, total: 9 });
  assert.equal(home.continueLearning[0]!.unit?.artwork, "physics/pendulum");
  assert.deepEqual(home.today.map((item) => item.kind), ["exam", "class", "assignment_due"]);
  assert.equal(home.nextClass?.location, "Room 2");
  assert.equal(home.results?.latest?.total, "17.5");
  assert.deepEqual(home.attendance, { attended: 11, total: 12 });
  assert.deepEqual(home.unavailable, []);
});

test("decodes the empty Home: no academy, nothing to show", () => {
  const home = decodeStudentHome(
    { ...homeAll(), notifications: { unread: 0 }, academies: [], continue_learning: [], next_class: null, today: [], records: { results: null, attendance: null } },
    null,
  );
  assert.equal(home.academies.length, 0);
  assert.equal(home.results, null);
  assert.equal(home.attendance, null);
});

test("refuses an answer for another scope or an item owned by another academy", () => {
  assert.throws(() => decodeStudentHome(homeAll(), A), /another scope/);
  assert.throws(() => decodeStudentHome({ ...homeAll(), scope: { academy_id: A } }, null), /another scope/);
  // One academy: every item must belong to it.
  const single = { ...homeAll(), scope: { academy_id: B } };
  assert.throws(() => decodeStudentHome(single, B), /another academy/);
  // All academies: every item must belong to a listed academy.
  const stray = homeAll();
  (stray.today as Record<string, unknown>[]).push({ kind: "assignment_due", academy_id: id("7"), id: id("8"), title: "Elsewhere", due_at: "2026-12-15T10:00:00Z" });
  assert.throws(() => decodeStudentHome(stray, null), /another academy/);
  // A scope that isn't listed.
  assert.throws(() => decodeStudentHome({ ...homeAll(), scope: { academy_id: id("7") } }, id("7")), /unlisted scope/);
});

test("rejects missing required fields, invalid clocks, inconsistent results and unrelated failures", () => {
  const data = homeAll();
  const [exam] = data.today as Record<string, unknown>[];
  const { results } = data.records as { results: { latest: Record<string, unknown> } };
  for (const patch of [
    { scope: {} }, { time_zone: "bad/zone" }, { records: {} }, { today: [{ ...exam, closes_at: null }] },
    { records: { results: { count: 1, latest: null }, attendance: null } },
    { records: { results: { ...results, count: 0 }, attendance: null } },
    { records: { results: { ...results, latest: { ...results.latest, max_score: "0" } }, attendance: null } },
    { unavailable: [{ section: "today", academy_id: id("7") }] },
  ]) assert.throws(() => decodeStudentHome({ ...data, ...patch }, null));
  const single = { ...data, scope: { academy_id: A } };
  assert.throws(() => decodeStudentHome({ ...single, unavailable: [{ section: "today", academy_id: B }] }, A));
  assert.doesNotThrow(() => decodeStudentHome({ ...single, unavailable: [{ section: "notifications", academy_id: B }] }, A));
});

test("rejects malformed values and skips unknown Today kinds and sources", () => {
  const broken = homeAll();
  (broken.continue_learning as Record<string, unknown>[])[0]!.progress = { completed: 10, total: 9 };
  assert.throws(() => decodeStudentHome(broken, null));
  const negative = homeAll();
  (negative.notifications as Record<string, unknown>).unread = -1;
  assert.throws(() => decodeStudentHome(negative, null));
  const insecure = homeAll();
  (insecure.account as Record<string, unknown>).avatar_url = "http://cdn.example/avatar.png";
  assert.throws(() => decodeStudentHome(insecure, null));
  const newer = homeAll();
  (newer.today as Record<string, unknown>[]).push({ kind: "webinar", academy_id: A, title: "Later" });
  (newer as Record<string, unknown>).unavailable = [{ section: "today", academy_id: A }, { section: "calendar", academy_id: null }];
  const home = decodeStudentHome(newer, null);
  assert.equal(home.today.length, 3);
  assert.deepEqual(home.unavailable, [{ section: "today", academyId: A }]);
});

test("reads All academies or one academy with the bearer and only an academy_id query", async () => {
  const { service, requests, scope } = harness([json(200, homeAll()), json(200, { ...homeAll(), scope: { academy_id: A }, continue_learning: [], today: [], next_class: null, records: { results: null, attendance: null } })]);
  const all = await service.read({ scope, academyId: null });
  assert.equal(all.ok, true);
  assert.equal(requests[0]!.url, `${ORIGIN}/api/v1/student/home`);
  assert.equal(requests[0]!.headers.Authorization, "Bearer bearer-token");
  const one = await service.read({ scope, academyId: A });
  assert.equal(one.ok && one.value.academyId, A);
  assert.equal(requests[1]!.url, `${ORIGIN}/api/v1/student/home?academy_id=${A}`);
});

test("maps failures by status and code; a malformed id never leaves the device", async () => {
  const cases: [Response | "lost", string][] = [
    [failure(404, "NOT_FOUND"), "not_connected"],
    [failure(403, "STUDENT_ACCOUNT_REQUIRED"), "student_required"],
    [failure(429, "THROTTLED"), "rate_limited"],
    [failure(503, "SERVICE_UNAVAILABLE"), "unavailable"],
    [json(200, { ...homeAll(), scope: { academy_id: B } }), "unavailable"],
    ["lost", "network"],
  ];
  for (const [reply, error] of cases) {
    const { service, scope } = harness([reply]);
    assert.deepEqual(await service.read({ scope, academyId: null }), { ok: false, error });
  }
  const { service, requests, scope } = harness([json(200, homeAll())]);
  assert.deepEqual(await service.read({ scope, academyId: "../ids" }), { ok: false, error: "not_connected" });
  assert.equal(requests.length, 0);
});
