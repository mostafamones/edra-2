import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { PreviewLessonAccessService } from "./previewLessonAccess.ts";
import { PREVIEW_ACCESS } from "./samples.ts";

const call = (service: PreviewLessonAccessService, key = service.newKey()) => ({
  scope: new AccountScope("preview-student"),
  academyId: service.lesson.academyId,
  lessonId: service.lesson.lessonId,
  key,
});

test("the lost-extension preview applies once, keeps the reread stale, and replays the first receipt", async () => {
  const service = new PreviewLessonAccessService("accessExtensionLost");
  const first = call(service);
  assert.deepEqual(await service.extend(first), { ok: false, failure: { error: "outcome_unknown" } });
  assert.equal(service.read().state, "expired");
  const replay = await service.extend(first);
  assert.equal(replay.ok && replay.grant.id, first.key);
  assert.equal(service.read().state, "start");
  assert.equal(service.read().extensionAvailable, false);
  // A new action can't spend a second extension.
  assert.deepEqual(await service.extend(call(service)), { ok: false, failure: { error: "extension_not_eligible", reason: "active" } });
});

test("the coupon preview accepts only its code, once", async () => {
  const service = new PreviewLessonAccessService("accessCoupon");
  assert.deepEqual(await service.redeemCoupon({ ...call(service), code: "PRV-0000-0000" }), { ok: false, failure: { error: "coupon_unavailable", format: false } });
  const key = service.newKey();
  assert.equal((await service.redeemCoupon({ ...call(service, key), code: PREVIEW_ACCESS.code.toLowerCase() })).ok, true);
  assert.deepEqual(await service.redeemCoupon({ ...call(service, key), code: "PRV-0000-0000" }), { ok: false, failure: { error: "idempotency_conflict" } });
  assert.deepEqual(await service.redeemCoupon({ ...call(service), code: PREVIEW_ACCESS.code }), { ok: false, failure: { error: "coupon_used" } });
});
