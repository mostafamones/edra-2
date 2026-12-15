import assert from "node:assert/strict";
import { test } from "node:test";

import { PublicApiClient } from "../api/publicClient.ts";
import { ProductionRegistrationService, codeErrorOf, type TransientAuth } from "./productionRegistration.ts";

const NOW = Date.parse("2026-12-15T10:00:00.000Z");
const ID = "6f1c2f0e-8a4b-4c1d-9e2f-0123456789ab";
const CLAIM = "c".repeat(43);
const TICKET = "rcv1.SEALED_ticket-value";

type Request = { path: string; body: Record<string, unknown>; headers: Record<string, string> };
type Reply = Response | "lost";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const error = (status: number, code: string, extra: { details?: unknown; retryAfter?: number } = {}) =>
  json(
    status,
    { error: { code, message: "Server message", request_id: "req", ...(extra.details ? { details: extra.details } : {}) } },
    extra.retryAfter ? { "Retry-After": String(extra.retryAfter) } : {},
  );

const challengeBody = {
  id: ID,
  claim: CLAIM,
  phone: "+201001234567",
  link: "https://wa.me/201000000000?text=EDRA-A-ABCDEFGHJKLM",
  expires_at: "2026-12-15T10:10:00.000Z",
  retry_at: "2026-12-15T10:00:15.000Z",
};

/** A scripted Edra API: each route answers from its queue (the last reply repeats); requests are recorded. */
function harness(routes: Record<string, Reply[]>, auth: Partial<TransientAuth> = {}) {
  const requests: Request[] = [];
  let now = NOW;
  const clients: Array<{ calls: string[] }> = [];
  const api = new PublicApiClient({
    origin: "https://learn.edra.example",
    newId: () => "req",
    retryDelaysMs: [0, 0],
    sleep: async () => {},
    fetch: async (url, init) => {
      const path = url.replace("https://learn.edra.example/", "");
      requests.push({ path, body: JSON.parse(String(init.body)), headers: init.headers as Record<string, string> });
      const queue = routes[path];
      if (!queue?.length) throw new Error(`unexpected ${path}`);
      const reply = queue.length > 1 ? queue.shift()! : queue[0]!;
      if (reply === "lost") throw new TypeError("Network request failed");
      return reply.clone();
    },
  });
  let ids = 0;
  const service = new ProductionRegistrationService({
    api,
    newId: () => `handle-${++ids}`,
    now: () => now,
    transientAuth: () => {
      const client = { calls: [] as string[] };
      clients.push(client);
      const record = <A extends unknown[], R>(name: string, run: ((...args: A) => Promise<R>) | undefined, fallback: R) =>
        async (...args: A) => {
          client.calls.push(name);
          return run ? run(...args) : fallback;
        };
      return {
        signUp: record("signUp", auth.signUp, { error: null, data: { session: null } }),
        verifyOtp: record("verifyOtp", auth.verifyOtp, { error: null, data: { session: { access_token: "otp-session" } } }),
        resend: record("resend", auth.resend, { error: null }),
        signInWithOtp: record("signInWithOtp", auth.signInWithOtp, { error: null }),
        signOut: record("signOut", auth.signOut, { error: null }),
      };
    },
  });
  return { service, requests, clients, advance: (ms: number) => (now += ms) };
}

const apiError = (status: number, code: string) => ({ __isAuthError: true, name: "AuthApiError", status, code });

test("signup start sends the documented body and maps every answer", async () => {
  const { service, requests } = harness({
    "api/v1/student/signup/verifications": [
      json(201, challengeBody),
      error(409, "SIGNUP_USE_CODE"),
      error(429, "THROTTLED", { retryAfter: 15 }),
      error(429, "THROTTLED", { retryAfter: 3600 }),
      error(400, "INVALID_REQUEST"),
      json(201, { ...challengeBody, link: "https://evil.example/?wa.me" }),
      "lost",
    ],
  });
  const input = { phone: "+201001234567", firstName: "Maya", lastName: "Hassan" };
  assert.deepEqual(await service.startSignup(input), {
    ok: true,
    value: { id: ID, claim: CLAIM, phone: "+201001234567", link: challengeBody.link, expiresAt: challengeBody.expires_at, retryAt: challengeBody.retry_at },
  });
  assert.deepEqual(requests[0]!.body, { phone: "+201001234567", first_name: "Maya", last_name: "Hassan" });
  assert.equal("Authorization" in requests[0]!.headers, false);
  assert.deepEqual(await service.startSignup(input), { ok: false, error: "use_code" });
  assert.deepEqual(await service.startSignup(input), { ok: false, error: "cooldown", retryAfter: 15 });
  assert.deepEqual(await service.startSignup(input), { ok: false, error: "rate_limited", retryAfter: 3600 });
  assert.deepEqual(await service.startSignup(input), { ok: false, error: "invalid_request" });
  assert.deepEqual(await service.startSignup(input), { ok: false, error: "unavailable" });
  assert.deepEqual(await service.startSignup(input), { ok: false, error: "network" });
  // A lost start is not repeated: a second challenge would supersede the first.
  assert.equal(requests.length, 7);
});

test("status reads are claim-gated, validated and retried", async () => {
  const { service, requests } = harness({
    [`api/v1/student/signup/verifications/${ID}/status`]: ["lost", json(200, { status: "verified" }), json(200, { status: "surprise" })],
  });
  assert.deepEqual(await service.readSignup({ id: ID, claim: CLAIM }), { ok: true, value: "verified" });
  assert.deepEqual(requests.map((r) => r.body), [{ claim: CLAIM }, { claim: CLAIM }]);
  assert.deepEqual(await service.readSignup({ id: ID, claim: CLAIM }), { ok: false, error: "unavailable" });
  assert.deepEqual(await service.readSignup({ id: "../../auth", claim: CLAIM }), { ok: false, error: "invalid_request" });
  assert.equal(requests.length, 3);
});

test("completion maps the documented refusals, and a lost answer is repeated until the server decides", async () => {
  const path = `api/v1/student/signup/verifications/${ID}/completion`;
  const cases: Array<[Reply, unknown]> = [
    [error(409, "VERIFICATION_PENDING"), { ok: false, error: "pending" }],
    [error(409, "ALREADY_REGISTERED"), { ok: false, error: "already_registered" }],
    [error(409, "SIGNUP_CONFLICT"), { ok: false, error: "conflict" }],
    [error(409, "SIGNUP_COMPLETED"), { ok: false, error: "completed" }],
    [error(410, "VERIFICATION_ENDED", { details: { status: "locked" } }), { ok: false, error: "locked" }],
    [error(410, "VERIFICATION_ENDED", { details: { status: "nonsense" } }), { ok: false, error: "not_found" }],
    [error(422, "WEAK_PASSWORD"), { ok: false, error: "weak_password" }],
    [error(503, "SERVICE_UNAVAILABLE"), { ok: false, error: "unavailable" }],
  ];
  for (const [reply, expected] of cases) {
    const { service } = harness({ [path]: [reply] });
    assert.deepEqual(await service.completeSignup({ id: ID, claim: CLAIM, password: "correct horse" }), expected);
  }
  const { service, requests } = harness({ [path]: ["lost", error(409, "SIGNUP_COMPLETED")] });
  assert.deepEqual(await service.completeSignup({ id: ID, claim: CLAIM, password: "correct horse" }), { ok: false, error: "completed" });
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1]!.body, { claim: CLAIM, password: "correct horse" });
});

test("the recovery ticket stays inside the service, is used once and is forgotten after use", async () => {
  const { service, requests } = harness({
    "api/v1/auth/recovery/verification": [json(200, { recovery_ticket: TICKET, expires_at: "2026-12-15T10:10:00.000Z" })],
    "api/v1/auth/recovery/password": [error(422, "WEAK_PASSWORD"), json(200, { password_changed: true, signed_out: true })],
  });
  const verified = await service.verifyRecoveryCode({ phone: "+201001234567", code: "123456" });
  assert.ok(verified.ok);
  assert.ok(!JSON.stringify(verified).includes(TICKET));
  assert.equal(verified.value.expiresAt, "2026-12-15T10:10:00.000Z");
  assert.deepEqual(await service.completeRecovery(verified.value, "weak"), { ok: false, error: "weak_password" });
  assert.equal(service.heldTickets, 1);
  assert.deepEqual(await service.completeRecovery(verified.value, "new password"), { ok: true, value: { otherSessionsSignedOut: true } });
  assert.deepEqual(requests.at(-1)!.body, { recovery_ticket: TICKET, password: "new password" });
  assert.equal(service.heldTickets, 0);
  // Single use: a repeat is refused locally.
  assert.deepEqual(await service.completeRecovery(verified.value, "new password"), { ok: false, error: "session_expired" });
  assert.equal(requests.length, 3);
});

test("recovery handles incomplete global sign-out, unknown outcomes, expiry and refusals", async () => {
  const verification = json(200, { recovery_ticket: TICKET, expires_at: "2026-12-15T10:10:00.000Z" });
  const run = async (replies: Reply[]) => {
    const h = harness({ "api/v1/auth/recovery/verification": [verification], "api/v1/auth/recovery/password": replies });
    const grant = await h.service.verifyRecoveryCode({ phone: "+201001234567", code: "123456" });
    assert.ok(grant.ok);
    return { ...h, grant: grant.value };
  };

  const incomplete = await run([error(502, "SIGN_OUT_INCOMPLETE", { details: { password_changed: true } })]);
  assert.deepEqual(await incomplete.service.completeRecovery(incomplete.grant, "new password"), { ok: true, value: { otherSessionsSignedOut: false } });
  assert.equal(incomplete.service.heldTickets, 0);

  const lost = await run(["lost", error(401, "RECOVERY_EXPIRED")]);
  assert.deepEqual(await lost.service.completeRecovery(lost.grant, "new password"), { ok: false, error: "outcome_unknown" });
  assert.equal(lost.service.heldTickets, 1);
  assert.deepEqual(await lost.service.completeRecovery(lost.grant, "new password"), { ok: false, error: "session_expired" });
  assert.equal(lost.service.heldTickets, 0);

  const expired = await run([json(200, { password_changed: true, signed_out: true })]);
  expired.advance(10 * 60_000);
  assert.deepEqual(await expired.service.completeRecovery(expired.grant, "new password"), { ok: false, error: "session_expired" });
  assert.equal(expired.requests.length, 1);

  const discarded = await run([json(200, { password_changed: true, signed_out: true })]);
  await discarded.service.discardRecovery(discarded.grant);
  assert.deepEqual(await discarded.service.completeRecovery(discarded.grant, "new password"), { ok: false, error: "session_expired" });

  const throttled = await run([error(429, "THROTTLED", { retryAfter: 60 })]);
  assert.deepEqual(await throttled.service.completeRecovery(throttled.grant, "new password"), { ok: false, error: "rate_limited", retryAfter: 60 });

  const { service } = harness({
    "api/v1/auth/recovery/verification": [error(422, "INVALID_CODE"), error(429, "THROTTLED", { retryAfter: 60 }), json(200, { recovery_ticket: "Bearer x", expires_at: "x" })],
  });
  assert.deepEqual(await service.verifyRecoveryCode({ phone: "+201001234567", code: "000000" }), { ok: false, error: "invalid_code" });
  assert.deepEqual(await service.verifyRecoveryCode({ phone: "+201001234567", code: "000000" }), { ok: false, error: "rate_limited", retryAfter: 60 });
  assert.deepEqual(await service.verifyRecoveryCode({ phone: "+201001234567", code: "000000" }), { ok: false, error: "unavailable" });
});

test("code operations use a fresh isolated client and discard any phone-code session at once", async () => {
  const { service, clients } = harness({});
  assert.deepEqual(await service.verifySignupCode({ phone: "+201001234567", code: "123456" }), { ok: true, value: null });
  assert.deepEqual(clients[0]!.calls, ["verifyOtp", "signOut"]);
  assert.deepEqual(await service.startCodeSignup({ phone: "+201001234567", fullName: "Maya Hassan", password: "correct horse" }), { ok: true, value: null });
  assert.deepEqual(await service.resendSignupCode("+201001234567"), { ok: true, value: null });
  assert.deepEqual(await service.requestRecoveryCode("+201001234567"), { ok: true, value: null });
  assert.equal(clients.length, 4);
  assert.deepEqual(clients.map((c) => c.calls[0]), ["verifyOtp", "signUp", "resend", "signInWithOtp"]);

  const failing = harness(
    {},
    {
      verifyOtp: async () => ({ error: apiError(403, "otp_expired"), data: { session: null } }),
      signUp: async () => ({ error: apiError(422, "phone_exists"), data: null }),
      signInWithOtp: async () => ({ error: apiError(422, "otp_disabled") }),
      resend: async () => ({ error: apiError(429, "over_sms_send_rate_limit") }),
    },
  );
  assert.deepEqual(await failing.service.verifySignupCode({ phone: "+201001234567", code: "000000" }), { ok: false, error: "invalid_code" });
  assert.deepEqual(await failing.service.startCodeSignup({ phone: "+201001234567", fullName: "A B", password: "correct horse" }), { ok: false, error: "already_registered" });
  // Unknown numbers answer like known ones.
  assert.deepEqual(await failing.service.requestRecoveryCode("+201009999999"), { ok: true, value: null });
  assert.deepEqual(await failing.service.resendSignupCode("+201001234567"), { ok: false, error: "rate_limited" });
  assert.deepEqual(failing.clients[0]!.calls, ["verifyOtp"]);
});

test("auth errors are classified by type and code, never by message", () => {
  assert.equal(codeErrorOf({ __isAuthError: true, name: "AuthRetryableFetchError", status: 0 }, "send"), "network");
  assert.equal(codeErrorOf(apiError(500, "sms_send_failed"), "send"), "delivery_failed");
  assert.equal(codeErrorOf(apiError(422, "weak_password"), "signup"), "weak_password");
  assert.equal(codeErrorOf(apiError(400, "anything"), "verify"), "unavailable");
  assert.equal(codeErrorOf(new Error("otp_expired"), "verify"), "unavailable");
});

test("recovery server failures spend the ticket; throttling keeps it; verification 503 can be repeated", async () => {
  const verification = json(200, { recovery_ticket: TICKET, expires_at: "2026-12-15T10:10:00.000Z" });
  const run = async (replies: Reply[]) => {
    const h = harness({ "api/v1/auth/recovery/verification": [verification], "api/v1/auth/recovery/password": replies });
    const grant = await h.service.verifyRecoveryCode({ phone: "+201001234567", code: "123456" });
    assert.ok(grant.ok);
    return { ...h, grant: grant.value };
  };

  for (const reply of [error(503, "SERVICE_UNAVAILABLE"), error(500, "INTERNAL"), error(502, "SIGN_OUT_INCOMPLETE"), error(504, "UNCODED_ERROR")]) {
    const failed = await run([reply]);
    assert.deepEqual(await failed.service.completeRecovery(failed.grant, "new password"), { ok: false, error: "password_maybe_changed" });
    assert.equal(failed.service.heldTickets, 0);
    // Never sent again.
    assert.deepEqual(await failed.service.completeRecovery(failed.grant, "new password"), { ok: false, error: "session_expired" });
    assert.equal(failed.requests.length, 2);
  }

  const throttled = await run([error(429, "THROTTLED", { retryAfter: 30 }), json(200, { password_changed: true, signed_out: true })]);
  assert.deepEqual(await throttled.service.completeRecovery(throttled.grant, "new password"), { ok: false, error: "rate_limited", retryAfter: 30 });
  assert.equal(throttled.service.heldTickets, 1);
  assert.deepEqual(await throttled.service.completeRecovery(throttled.grant, "new password"), { ok: true, value: { otherSessionsSignedOut: true } });
  assert.equal(throttled.requests.at(-1)!.body.recovery_ticket, TICKET);

  const { service, requests } = harness({ "api/v1/auth/recovery/verification": [error(503, "SERVICE_UNAVAILABLE"), verification] });
  assert.deepEqual(await service.verifyRecoveryCode({ phone: "+201001234567", code: "123456" }), { ok: false, error: "unavailable" });
  // Not repeated automatically; the caller repeats the same code.
  assert.equal(requests.length, 1);
  assert.ok((await service.verifyRecoveryCode({ phone: "+201001234567", code: "123456" })).ok);
  assert.deepEqual(requests[0]!.body, requests[1]!.body);
});
