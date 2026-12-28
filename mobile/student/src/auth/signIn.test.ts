import assert from "node:assert/strict";
import { test } from "node:test";

import { classifySignInError } from "./classify.ts";
import { isOrdinarySession, jwtClaims } from "./jwt.ts";
import { passwordSignIn, verifyStudentSession } from "./passwordSignIn.ts";
import { serialMutations, sessionKey } from "./localSignOut.ts";

const auth = (name: string, extra: object = {}) => ({ __isAuthError: true, name, ...extra });

test("sign-in errors are classified by type and server code, never message", () => {
  assert.equal(classifySignInError(auth("AuthApiError", { status: 400, code: "invalid_credentials" })), "invalidCredentials");
  assert.equal(classifySignInError(auth("AuthApiError", { status: 429, code: "over_request_rate_limit" })), "rateLimited");
  assert.equal(classifySignInError(auth("AuthApiError", { status: 400, code: "over_request_rate_limit" })), "rateLimited");
  assert.equal(classifySignInError(auth("AuthApiError", { status: 400, code: "phone_not_confirmed" })), "phoneNotConfirmed");
  assert.equal(classifySignInError(auth("AuthApiError", { status: 500 })), "other");
  assert.equal(classifySignInError(auth("AuthRetryableFetchError")), "network");
  assert.equal(classifySignInError(new Error("Invalid login credentials")), "other");
  assert.equal(classifySignInError(null), "other");
});

const base64Url = (value: string) => Buffer.from(value).toString("base64url");
const token = (claims: object) => `${base64Url('{"alg":"HS256"}')}.${base64Url(JSON.stringify(claims))}.sig`;

test("only password sessions count as ordinary student access", () => {
  assert.equal(isOrdinarySession(token({ amr: [{ method: "password", timestamp: 1 }] })), true);
  assert.equal(isOrdinarySession(token({ sub: "u1" })), true);
  for (const method of ["otp", "recovery", "magiclink"]) {
    assert.equal(isOrdinarySession(token({ amr: [{ method: "password" }, { method }] })), false, method);
    assert.equal(isOrdinarySession(token({ amr: [method] })), false, `${method} as a string`);
  }
  assert.equal(isOrdinarySession("not-a-jwt"), false);
  assert.equal(isOrdinarySession(`a.${base64Url("[1]")}.c`), false);
});

test("claims decode UTF-8 and keep the session key derivation", () => {
  assert.deepEqual(jwtClaims(token({ name: "منى", session_id: "s-1" })), { name: "منى", session_id: "s-1" });
  assert.equal(jwtClaims("a.%%%.c"), null);
  assert.equal(sessionKey(JSON.stringify({ access_token: token({ session_id: "s-1" }), refresh_token: "r" })), "session:s-1");
  assert.equal(sessionKey(JSON.stringify({ access_token: "x", refresh_token: "r" })), "refresh:r");
});

test("a restricted password response is cleared before a queued sign-in can store its session", async () => {
  const events: string[] = [];
  const signIn = passwordSignIn(serialMutations(), async ({ phone }) => {
    events.push(phone);
    const method = phone === "first" ? "recovery" : "password";
    return { error: null, data: { session: { access_token: token({ amr: [{ method }] }), user: { id: phone } } } };
  }, async () => {
    await Promise.resolve();
    events.push("cleared");
    return true;
  });
  const rejected = assert.rejects(signIn("first", "test"), { kind: "other" });
  const accepted = signIn("next", "test");
  await rejected;
  assert.deepEqual(await accepted, { userId: "next" });
  assert.deepEqual(events, ["first", "cleared", "next"]);
});

test("verifyStudentSession probes setup once with bearer-only credentials and classifies refusals", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const nextResponses: Array<Response | Error> = [
    new Response(JSON.stringify({ next_step: "done" }), { status: 200 }),
    new Response(JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Sign in again" } }), { status: 401 }),
    new Response(JSON.stringify({ error: { code: "STUDENT_ACCOUNT_REQUIRED", message: "Staff" } }), { status: 403 }),
    new Response(JSON.stringify({ error: { code: "ACCOUNT_PHONE_UNVERIFIED", message: "Unverified" } }), { status: 403 }),
    new Response(JSON.stringify({ error: { code: "FORBIDDEN", message: "No" } }), { status: 403 }),
    new Response(JSON.stringify({ error: { code: "THROTTLED", message: "Slow down" } }), { status: 429 }),
    new Response(JSON.stringify({ error: { code: "SERVICE_UNAVAILABLE", message: "Down" } }), { status: 503 }),
    new Response("<html>not json</html>", { status: 200 }),
    new TypeError("Network request failed"),
  ];
  const verify = verifyStudentSession({
    origin: "https://api.example.com/",
    fetch: async (url, init) => {
      calls.push({ url, init });
      const next = nextResponses.shift();
      if (!next) throw new Error("unexpected fetch");
      if (next instanceof Error) throw next;
      return next;
    },
  });

  await verify("tok-ok");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, "https://api.example.com/api/v1/student/setup");
  assert.equal(calls[0]!.init.method, "GET");
  assert.equal(calls[0]!.init.credentials, "omit");
  assert.equal(calls[0]!.init.redirect, "error");
  assert.deepEqual(calls[0]!.init.headers, { Authorization: "Bearer tok-ok", Accept: "application/json" });

  await assert.rejects(verify("tok-401"), { kind: "sessionNotAllowed" });
  assert.equal(calls.length, 2, "401 does not trigger a retry");
  await assert.rejects(verify("tok-staff"), { kind: "studentAccountRequired" });
  await assert.rejects(verify("tok-unverified"), { kind: "phoneNotConfirmed" });
  await assert.rejects(verify("tok-403-other"), { kind: "other" });
  await assert.rejects(verify("tok-429"), { kind: "rateLimited" });
  await assert.rejects(verify("tok-503"), { kind: "other" });
  await assert.rejects(verify("tok-html"), { kind: "other" });
  await assert.rejects(verify("tok-net"), { kind: "network" });
});

test("verifyStudentSession treats timeouts and redirects as network failures", async () => {
  const timedOut = verifyStudentSession({
    origin: "https://api.example.com",
    timeoutMs: 10,
    fetch: (_url, init) =>
      new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted")))),
  });
  await assert.rejects(timedOut("tok"), { kind: "network" });

  const redirected = verifyStudentSession({
    origin: "https://api.example.com",
    fetch: async () => ({ status: 200, redirected: true, text: async () => '{"next_step":"done"}' } as Response),
  });
  await assert.rejects(redirected("tok"), { kind: "network" });
});

test("a session refused by the student API is cleared inside the mutation queue before any next sign-in", async () => {
  const events: string[] = [];
  const signIn = passwordSignIn(
    serialMutations(),
    async ({ phone }) => {
      events.push(`auth:${phone}`);
      return { error: null, data: { session: { access_token: token({ amr: [{ method: "password" }], sub: phone }), user: { id: phone } } } };
    },
    async () => {
      await Promise.resolve();
      events.push("cleared");
      return true;
    },
    verifyStudentSession({
      origin: "https://api.example.com",
      fetch: async (_url, init) => {
        const authHeader = (init.headers as Record<string, string>).Authorization;
        const jwt = authHeader.replace(/^Bearer /, "");
        const sub = jwtClaims(jwt)?.sub;
        events.push(`verify:${String(sub)}`);
        return sub === "rejected"
          ? new Response(JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Inactive" } }), { status: 401 })
          : new Response(JSON.stringify({ next_step: "done" }), { status: 200 });
      },
    }),
  );

  const rejected = assert.rejects(signIn("rejected", "pw"), { kind: "sessionNotAllowed" });
  const accepted = signIn("accepted", "pw");
  await rejected;
  assert.deepEqual(await accepted, { userId: "accepted" });
  assert.deepEqual(events, ["auth:rejected", "verify:rejected", "cleared", "auth:accepted", "verify:accepted"]);
});
