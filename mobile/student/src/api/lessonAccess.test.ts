import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountScope } from "../core/scope.ts";
import { ApiClient, type IdempotencyKey } from "./client.ts";
import { ApiLessonAccessService, decodeReceipt } from "./lessonAccess.ts";

const ORIGIN = "https://learn.edra.example";
const ACADEMY = "8f1d2c3b-1111-4222-8333-444455556666";
const LESSON = "1b7a4e1c-2222-4333-8444-555566667777";
const KEY = "3c7a4e1c-2222-4333-8444-555566667777" as IdempotencyKey;
const OTHER_KEY = "4c7a4e1c-2222-4333-8444-555566667777";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const failure = (status: number, code: string, details?: unknown, headers: Record<string, string> = {}) =>
  json(status, { error: { code, message: "Server message", request_id: "req", details } }, headers);
const receipt = (id: string = KEY, extra: Record<string, unknown> = {}) => ({
  grant: { id, issued_at: "2026-12-15T10:00:00.000Z", expires_at: "2026-12-17T10:00:00.000Z", previous_expiry: "2026-12-14T18:00:00.000Z", ...extra },
});

function harness(replies: (Response | "lost")[]) {
  const requests: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
  const api = new ApiClient({
    origin: ORIGIN,
    auth: { accessToken: async () => "bearer-token" },
    newId: () => "5c7a4e1c-2222-4333-8444-555566667777",
    fetch: async (url, init) => {
      requests.push({ url, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body });
      const reply = replies.length > 1 ? replies.shift()! : replies[0]!;
      if (reply === "lost") throw new TypeError("Network request failed");
      return reply;
    },
  });
  return { service: new ApiLessonAccessService(api), requests, scope: new AccountScope("user-1") };
}

const call = (scope: AccountScope) => ({ scope, academyId: ACADEMY, lessonId: LESSON, key: KEY });

test("redeeming posts only the code under the action's key to the lesson's coupon route and decodes the grant", async () => {
  const h = harness([json(200, receipt(KEY, { previous_expiry: null }))]);
  const result = await h.service.redeemCoupon({ ...call(h.scope), code: "REG-AB7K-9M3R" });
  assert.deepEqual(result, {
    ok: true,
    grant: { id: KEY, issuedAt: "2026-12-15T10:00:00.000Z", expiresAt: "2026-12-17T10:00:00.000Z", previousExpiry: null },
  });
  const [request] = h.requests;
  assert.equal(request!.url, `${ORIGIN}/api/v1/student/academies/${ACADEMY}/lessons/${LESSON}/coupon-redemptions`);
  assert.equal(request!.method, "POST");
  assert.equal(request!.headers["Idempotency-Key"], KEY);
  assert.equal(request!.headers.Authorization, "Bearer bearer-token");
  assert.equal(request!.body, JSON.stringify({ code: "REG-AB7K-9M3R" }));
});

test("the extension posts no body under the action's key", async () => {
  const h = harness([json(200, receipt())]);
  const result = await h.service.extend(call(h.scope));
  assert.equal(result.ok, true);
  const [request] = h.requests;
  assert.equal(request!.url, `${ORIGIN}/api/v1/student/academies/${ACADEMY}/lessons/${LESSON}/extension`);
  assert.equal(request!.body, undefined);
  assert.equal(request!.headers["Content-Type"], undefined);
  assert.equal(request!.headers["Idempotency-Key"], KEY);
});

test("the receipt is strict: it must be this action's grant and end after it starts", () => {
  assert.throws(() => decodeReceipt(receipt(OTHER_KEY), KEY));
  assert.throws(() => decodeReceipt(receipt(KEY, { expires_at: "2026-12-15T10:00:00.000Z" }), KEY));
  assert.throws(() => decodeReceipt(receipt(KEY, { issued_at: "yesterday" }), KEY));
  assert.throws(() => decodeReceipt({ grant: { id: KEY, issued_at: "2026-12-15T10:00:00.000Z", expires_at: "2026-12-17T10:00:00.000Z" } }, KEY));
  assert.throws(() => decodeReceipt({}, KEY));
  assert.equal(decodeReceipt(receipt(KEY.toUpperCase()), KEY).id, KEY.toUpperCase());
});

test("an unreadable or foreign receipt leaves the outcome unknown so the same key is replayed", async () => {
  for (const reply of [json(200, receipt(OTHER_KEY)), new Response("<html>", { status: 200 })]) {
    const h = harness([reply]);
    assert.deepEqual(await h.service.extend(call(h.scope)), { ok: false, failure: { error: "outcome_unknown" } });
  }
});

test("a lost response, a timeout's network failure and every 5xx are outcome unknown, never success or refusal", async () => {
  for (const reply of ["lost" as const, failure(500, "INTERNAL"), failure(503, "SERVICE_UNAVAILABLE"), new Response("", { status: 502 })]) {
    const h = harness([reply]);
    assert.deepEqual(await h.service.redeemCoupon({ ...call(h.scope), code: "AB7K9M3R" }), { ok: false, failure: { error: "outcome_unknown" } });
  }
});

test("refusals map by status and stable code with their details", async () => {
  const cases: [Response, unknown][] = [
    [failure(422, "COUPON_UNAVAILABLE"), { error: "coupon_unavailable", format: false }],
    [failure(422, "COUPON_UNAVAILABLE", { reason: "format" }), { error: "coupon_unavailable", format: true }],
    [failure(422, "COUPON_TYPE_MISMATCH"), { error: "coupon_type_mismatch" }],
    [failure(409, "COUPON_USED"), { error: "coupon_used" }],
    [failure(409, "PREREQUISITES_REQUIRED"), { error: "prerequisites_required" }],
    [failure(409, "EXTENSION_USED"), { error: "extension_used" }],
    [failure(409, "EXTENSION_NOT_ELIGIBLE", { reason: "never_granted" }), { error: "extension_not_eligible", reason: "never_granted" }],
    [failure(409, "EXTENSION_NOT_ELIGIBLE", { reason: "surprise" }), { error: "extension_not_eligible", reason: null }],
    [failure(409, "IDEMPOTENCY_CONFLICT"), { error: "idempotency_conflict" }],
    [failure(429, "THROTTLED", undefined, { "Retry-After": "600" }), { error: "rate_limited", retryAfter: 600 }],
    [failure(404, "NOT_FOUND"), { error: "not_found" }],
    [failure(403, "LEARNING_UNAVAILABLE", { reason: "suspended" }), { error: "learning_unavailable", reason: "suspended" }],
    [failure(403, "LEARNING_UNAVAILABLE", { reason: "not_started" }), { error: "learning_unavailable", reason: "not_started" }],
    [failure(403, "LESSON_ACCESS_REQUIRED"), { error: "access_required" }],
    [failure(403, "STUDENT_ACCOUNT_REQUIRED"), { error: "student_required" }],
    [failure(400, "INVALID_REQUEST"), { error: "invalid" }],
  ];
  for (const [reply, expected] of cases) {
    const h = harness([reply]);
    assert.deepEqual(await h.service.redeemCoupon({ ...call(h.scope), code: "AB7K9M3R" }), { ok: false, failure: expected });
  }
});

test("401 refreshes once and replays with the same key and body, then reports unauthenticated", async () => {
  const h = harness([failure(401, "UNAUTHENTICATED"), json(200, receipt())]);
  assert.equal((await h.service.extend(call(h.scope))).ok, true);
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[1]!.headers["Idempotency-Key"], KEY);

  const denied = harness([failure(401, "UNAUTHENTICATED"), failure(401, "UNAUTHENTICATED")]);
  assert.deepEqual(await denied.service.extend(call(denied.scope)), { ok: false, failure: { error: "unauthenticated" } });
});

test("malformed ids never reach the network", async () => {
  const h = harness([json(200, receipt())]);
  assert.deepEqual(await h.service.extend({ ...call(h.scope), lessonId: "../units" }), { ok: false, failure: { error: "not_found" } });
  assert.deepEqual(await h.service.extend({ ...call(h.scope), key: "not-a-key" as IdempotencyKey }), { ok: false, failure: { error: "invalid" } });
  assert.equal(h.requests.length, 0);
});

test("an ended account cancels without committing", async () => {
  const h = harness([json(200, receipt())]);
  h.scope.end();
  assert.deepEqual(await h.service.extend(call(h.scope)), { ok: false, failure: { error: "cancelled" } });
});
