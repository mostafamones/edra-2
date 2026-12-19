import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { ApiAttendanceService, decodeAttendanceDetail, decodeAttendanceHistory } from "./attendance.ts";
import { ApiClient } from "./client.ts";

const ID = "80000000-0000-4000-8000-000000000001";
const SESSION = "80000000-0000-4000-8000-000000000002";
const OTHER = "80000000-0000-4000-8000-000000000003";
const AT = "2026-12-11T16:00:00+00:00";
const target = { academyId: ID, sessionId: SESSION, scheduleId: null };
const history = {
  academy_id: ID, period: "30_days", time_zone: "Africa/Cairo",
  items: [{
    academy_id: ID, session_id: SESSION, title: "Original", starts_at: AT, status: "absent", expected: true,
    mandatory: true, made_up: true, replacement_for: [],
  }],
  summary: { attended: 0, expected: 1, rate: 0, counts: { present: 0, late: 0, absent: 1, excused: 0 } },
};
const detail = {
  academy_id: ID, time_zone: "Africa/Cairo",
  detail: {
    session_id: SESSION, schedule_id: null, starts_at: AT, ends_at: null, location: null, title: "Original",
    state: "ended", status: "absent", mandatory: true,
    related: [{ session_id: OTHER, title: "Replacement", starts_at: AT, status: "late", relationship: "replacement" }],
    materials: [{ title: "Thesis", made_up: true, lesson: null }],
  },
};

test("decodes the official mark independently of make-up coverage", () => {
  const snapshot = decodeAttendanceHistory(history, ID, "30_days");
  assert.equal(snapshot.items[0]?.status, "absent");
  assert.equal(snapshot.items[0]?.madeUp, true);
  assert.equal(snapshot.summary.rate, 0);
  assert.deepEqual(decodeAttendanceDetail(detail, target).materials, [{ title: "Thesis", madeUp: true, lesson: null }]);
  assert.equal(decodeAttendanceDetail(detail, target).related[0]?.relationship, "replacement");
});

test("rejects foreign, stale, and unpublished responses", () => {
  assert.throws(() => decodeAttendanceHistory(history, ID, "90_days"));
  assert.throws(() => decodeAttendanceHistory({ ...history, items: [{ ...history.items[0], academy_id: OTHER }] }, ID, "30_days"));
  assert.throws(() => decodeAttendanceDetail(detail, { ...target, sessionId: OTHER }));
  assert.throws(() => decodeAttendanceDetail({ ...detail, detail: { ...detail.detail, status: null } }, target));
});

test("transmits the planned occurrence or selected period on the bearer transport and respects account cancellation", async () => {
  const seen: URL[] = [];
  const service = new ApiAttendanceService(new ApiClient({
    origin: "https://edra.example",
    auth: { accessToken: async () => "bearer-token" },
    newId: () => ID,
    fetch: async (url, init) => {
      seen.push(new URL(url));
      assert.equal(new Headers(init.headers).get("authorization"), "Bearer bearer-token");
      const planned = new URL(url).searchParams.has("schedule_id");
      return Response.json(planned ? {
        error: { code: "NOT_FOUND", message: "Missing", request_id: ID },
      } : history, { status: planned ? 404 : 200 });
    },
  }));
  const scope = new AccountScope("student");
  assert.equal((await service.history({ academyId: ID, period: "30_days", scope })).ok, true);
  assert.deepEqual(await service.detail({ academyId: ID, sessionId: null, scheduleId: SESSION, scope, startsAt: AT }), { ok: false, error: "not_found" });
  assert.equal(seen[0]?.pathname, "/api/v1/student/attendance");
  assert.deepEqual(Object.fromEntries(seen[0]!.searchParams), { academy_id: ID, period: "30_days" });
  assert.deepEqual(Object.fromEntries(seen[1]!.searchParams), { academy_id: ID, schedule_id: SESSION, starts_at: AT });
  scope.end();
  assert.deepEqual(await service.history({ academyId: ID, period: "30_days", scope }), { ok: false, error: "cancelled" });
  assert.equal(seen.length, 2);
});
