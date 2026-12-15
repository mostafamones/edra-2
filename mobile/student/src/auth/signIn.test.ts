import assert from "node:assert/strict";
import { test } from "node:test";

import { classifySignInError } from "./classify.ts";
import { isOrdinarySession, jwtClaims } from "./jwt.ts";
import { passwordSignIn } from "./passwordSignIn.ts";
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
