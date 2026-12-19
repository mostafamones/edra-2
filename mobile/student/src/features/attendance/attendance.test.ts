import assert from "node:assert/strict";
import { test } from "node:test";

import type { AttendanceRow } from "../../api/attendance.ts";
import { AccountScope } from "../../core/scope.ts";
import { createPreviewAttendance } from "../../dev/previewAttendance.ts";
import { PREVIEW_ACADEMY_ID } from "../../dev/previewStudentHome.ts";
import { classDate, classHistory, chronological } from "./present.ts";

test("history filters by the official mark while timeline orders by the instant", () => {
  const row: AttendanceRow = { academyId: "academy", sessionId: "original", title: "Writing",
    startsAt: "2026-12-07T21:59:00Z", status: "absent", mandatory: true, expected: true, replacementFor: [], madeUp: true };
  const later: AttendanceRow = { ...row, sessionId: "replacement", status: "present", startsAt: "2026-12-07T22:01:00Z" };
  assert.deepEqual(classHistory([later, row], "absent"), [row]);
  assert.deepEqual(chronological([later, row]), [row, later]);
  assert.equal(classDate(row.startsAt).day, "7");
  assert.equal(classDate(later.startsAt).day, "8");
});

test("preview traverses both replacement directions and keeps an eligible lesson target", async () => {
  const scope = new AccountScope("preview");
  const service = createPreviewAttendance();
  const result = await service.history({ scope, academyId: null, period: "30_days" });
  assert.ok(result.ok);
  const original = result.value.items.find((row) => row.madeUp);
  assert.ok(original);
  const target = { scope, academyId: original.academyId, sessionId: original.sessionId, scheduleId: null };
  const detail = await service.detail(target);
  assert.ok(detail.ok);
  assert.equal(detail.value.materials.filter((material) => material.madeUp).length, 2);
  const replacement = await service.detail({ ...target, sessionId: detail.value.related[0]!.sessionId });
  assert.ok(replacement.ok);
  assert.equal(replacement.value.related[0]?.sessionId, original.sessionId);
  const active = result.value.items.find((row) => row.academyId === PREVIEW_ACADEMY_ID);
  assert.ok(active);
  const eligible = await service.detail({ ...target, academyId: active.academyId, sessionId: active.sessionId });
  assert.ok(eligible.ok);
  assert.equal(eligible.value.materials[0]?.lesson?.id.endsWith("120"), true);
});
