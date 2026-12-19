import assert from "node:assert/strict";
import { test } from "node:test";

import type { RecoveryGrant, RegistrationService } from "../../auth/registration.ts";
import { RecoveryFlow } from "./recoveryFlow.ts";
import { START, deferred, fakeClock, flush, scriptedService } from "./testSupport.ts";
import { REGISTRATION_MESSAGES } from "./validation.ts";

function setup(overrides: Partial<RegistrationService> = {}) {
  const time = fakeClock();
  const scripted = scriptedService(overrides);
  const changed: number[] = [];
  const flow = new RecoveryFlow({ service: scripted.service, clock: time.clock, onPasswordChanged: () => void changed.push(1) });
  return { flow, time, changed, ...scripted };
}

async function toPassword(flow: RecoveryFlow) {
  flow.setPhone("+20 100 123 4567");
  await flow.requestCode();
  flow.setCode("246810");
  await flow.verifyCode();
}

test("the number is validated, then a code is requested for the normalized number", async () => {
  const { flow, calls } = setup();
  assert.equal(await flow.requestCode(), "phone");
  assert.equal(flow.phoneError, REGISTRATION_MESSAGES.phoneRequired);
  flow.setPhone("٠١٠٠١٢٣٤٥٦٧");
  assert.equal(await flow.requestCode(), "code");
  assert.deepEqual(calls, [["requestRecoveryCode", "+201001234567"]]);
  assert.equal(flow.step, "code");
  assert.equal(flow.verifyingPhone, "+201001234567");
  assert.equal(flow.resendAt, START + 60_000);
});

test("request failures stay on the number with their message", async () => {
  for (const [error, message] of [
    ["delivery_failed", REGISTRATION_MESSAGES.deliveryFailed],
    ["rate_limited", REGISTRATION_MESSAGES.rateLimited],
    ["network", REGISTRATION_MESSAGES.network],
  ] as const) {
    const { flow } = setup({ requestRecoveryCode: async () => ({ ok: false, error }) });
    flow.setPhone("01001234567");
    await flow.requestCode();
    assert.equal(flow.step, "phone");
    assert.equal(flow.formError, message);
  }
});

test("code errors clear the code; resend honors the cooldown", async () => {
  const { flow, time, calls } = setup({
    verifyRecoveryCode: async ({ code }) => (code === "000000" ? { ok: false, error: "expired_code" } : { ok: false, error: "invalid_code" }),
  });
  flow.setPhone("01001234567");
  await flow.requestCode();
  flow.setCode("12");
  assert.equal(await flow.verifyCode(), "code");
  assert.equal(flow.codeError, REGISTRATION_MESSAGES.codeRequired);
  flow.setCode("123456");
  await flow.verifyCode();
  assert.equal(flow.codeError, REGISTRATION_MESSAGES.invalidCode);
  assert.equal(flow.code, "");
  flow.setCode("000000");
  await flow.verifyCode();
  assert.equal(flow.codeError, REGISTRATION_MESSAGES.expiredCode);
  await flow.resendCode();
  assert.equal(calls.filter(([name]) => name === "requestRecoveryCode").length, 1);
  await time.advance(60_000);
  await flow.resendCode();
  assert.equal(calls.filter(([name]) => name === "requestRecoveryCode").length, 2);
  assert.equal(flow.notice, REGISTRATION_MESSAGES.codeResent);
});

test("a verified code yields a grant used only to set the password; success hands back to sign-in", async () => {
  const { flow, calls } = setup();
  await toPassword(flow);
  assert.equal(flow.step, "password");
  assert.equal(flow.verified, true);
  assert.equal(flow.code, "");

  assert.equal(await flow.submitPassword(), "password");
  assert.equal(flow.passwordError, REGISTRATION_MESSAGES.passwordRequired);
  flow.setPassword("new password");
  assert.equal(await flow.submitPassword(), "confirm");
  assert.equal(flow.confirmError, REGISTRATION_MESSAGES.confirmRequired);
  flow.setConfirmPassword("new passwor");
  assert.equal(await flow.submitPassword(), "confirm");
  assert.equal(flow.confirmError, REGISTRATION_MESSAGES.confirmMismatch);
  flow.setConfirmPassword("new password");
  await flow.submitPassword();

  assert.deepEqual(calls.at(-1), ["completeRecovery", [{ handle: "grant-1" }, "new password"]]);
  assert.equal(flow.step, "done");
  assert.deepEqual(flow.outcome, { phone: "+201001234567", notice: REGISTRATION_MESSAGES.passwordUpdated, warning: false });
  assert.equal(flow.password, "");
  assert.equal(flow.confirmPassword, "");
  assert.equal(flow.verified, false);
  assert.ok(!calls.some(([name]) => name === "discardRecovery"));
});

test("a password change whose global sign-out failed still finishes, with a warning", async () => {
  const { flow } = setup({ completeRecovery: async () => ({ ok: true, value: { otherSessionsSignedOut: false } }) });
  await toPassword(flow);
  flow.setPassword("new password");
  flow.setConfirmPassword("new password");
  await flow.submitPassword();
  assert.deepEqual(flow.outcome, { phone: "+201001234567", notice: REGISTRATION_MESSAGES.passwordUpdatedOthersRemain, warning: true });
});

test("a refused password keeps the grant; an expired recovery asks for a new code", async () => {
  let attempt = 0;
  const { flow, calls } = setup({
    completeRecovery: async () => {
      attempt += 1;
      if (attempt <= 2) return { ok: false, error: "weak_password" };
      return { ok: false, error: "session_expired" };
    },
  });
  await toPassword(flow);
  flow.setPassword("old password");
  flow.setConfirmPassword("old password");
  assert.equal(await flow.submitPassword(), "password");
  assert.equal(flow.passwordError, REGISTRATION_MESSAGES.weakRecoveryPassword);
  assert.equal(flow.confirmPassword, "");
  assert.equal(flow.verified, true);
  flow.setPassword("another one");
  flow.setConfirmPassword("another one");
  await flow.submitPassword();
  assert.equal(flow.passwordError, REGISTRATION_MESSAGES.weakRecoveryPassword);
  flow.setPassword("a third one");
  flow.setConfirmPassword("a third one");
  await flow.submitPassword();
  assert.equal(flow.step, "code");
  assert.equal(flow.verified, false);
  assert.equal(flow.formError, REGISTRATION_MESSAGES.recoveryExpired);
  assert.equal(flow.resendAt, null);
  assert.equal(flow.password, "");
  assert.equal(calls.filter(([name]) => name === "completeRecovery").length, 3);
});

test("back from the password step withdraws the grant and returns to the number", async () => {
  const { flow, calls } = setup();
  await toPassword(flow);
  flow.setPassword("typed");
  assert.equal(flow.back(), true);
  assert.equal(flow.step, "phone");
  assert.equal(flow.password, "");
  assert.equal(flow.verified, false);
  assert.deepEqual(calls.at(-1), ["discardRecovery", { handle: "grant-1" }]);
  assert.equal(flow.phone, "+20 100 123 4567");
  assert.equal(flow.back(), false);
});

test("disposal withdraws an unused grant, including one that arrives after cancellation", async () => {
  const first = setup();
  await toPassword(first.flow);
  first.flow.dispose();
  assert.deepEqual(first.calls.at(-1), ["discardRecovery", { handle: "grant-1" }]);

  const late = deferred<{ ok: true; value: RecoveryGrant }>();
  const second = setup({ verifyRecoveryCode: () => late.promise });
  second.flow.setPhone("01001234567");
  await second.flow.requestCode();
  second.flow.setCode("246810");
  const verifying = second.flow.verifyCode();
  second.flow.dispose();
  late.resolve({ ok: true, value: { handle: "late-grant" } });
  await verifying;
  await flush();
  assert.equal(second.flow.verified, false);
  assert.equal(second.flow.step, "code");
  assert.deepEqual(second.calls.at(-1), ["discardRecovery", { handle: "late-grant" }]);
});

test("recovery never signs anyone in", async () => {
  const { flow, names } = setup();
  await toPassword(flow);
  flow.setPassword("new password");
  flow.setConfirmPassword("new password");
  await flow.submitPassword();
  assert.deepEqual(names(), ["requestRecoveryCode", "verifyRecoveryCode", "completeRecovery"]);
  assert.ok(!("signIn" in flow));
});

test("an unanswered update can be repeated; a used ticket then means the password may have changed", async () => {
  let attempt = 0;
  const { flow, changed, calls } = setup({
    completeRecovery: async () => (++attempt === 1 ? { ok: false, error: "outcome_unknown" } : { ok: false, error: "session_expired" }),
  });
  await toPassword(flow);
  flow.setPassword("new password");
  flow.setConfirmPassword("new password");
  assert.equal(await flow.submitPassword(), null);
  assert.equal(flow.step, "password");
  assert.equal(flow.verified, true);
  assert.equal(flow.formError, REGISTRATION_MESSAGES.recoveryUnknown);
  await flow.submitPassword();
  assert.equal(flow.step, "done");
  assert.deepEqual(flow.outcome, { phone: "+201001234567", notice: REGISTRATION_MESSAGES.passwordMaybeChanged, warning: true });
  assert.equal(flow.password, "");
  assert.equal(calls.filter(([name]) => name === "completeRecovery").length, 2);
  await flush();
  assert.equal(changed.length, 1);
});

test("a grant past its expiry is not sent; success clears local account data", async () => {
  const expiring = setup({
    verifyRecoveryCode: async () => ({ ok: true, value: { handle: "grant-1", expiresAt: new Date(START + 10 * 60_000).toISOString() } }),
  });
  await toPassword(expiring.flow);
  await expiring.time.advance(10 * 60_000);
  expiring.flow.setPassword("new password");
  expiring.flow.setConfirmPassword("new password");
  await expiring.flow.submitPassword();
  assert.equal(expiring.flow.step, "code");
  assert.equal(expiring.flow.formError, REGISTRATION_MESSAGES.recoveryExpired);
  assert.ok(!expiring.names().includes("completeRecovery"));

  const { flow, changed } = setup();
  await toPassword(flow);
  flow.setPassword("new password");
  flow.setConfirmPassword("new password");
  await flow.submitPassword();
  await flush();
  assert.equal(changed.length, 1);
});

test("leaving aborts the requests in flight", async () => {
  const pending = deferred<{ ok: true; value: null }>();
  const { flow, signals } = setup({ requestRecoveryCode: () => pending.promise });
  flow.setPhone("01001234567");
  const requesting = flow.requestCode();
  flow.dispose();
  assert.equal(signals[0]?.aborted, true);
  pending.resolve({ ok: true, value: null });
  await requesting;
  assert.equal(flow.step, "phone");
});

{
  test("a server failure (5xx) ends recovery: the password may have changed", async () => {
    const { flow, changed, calls } = setup({ completeRecovery: async () => ({ ok: false, error: "password_maybe_changed" }) });
    await toPassword(flow);
    flow.setPassword("new password");
    flow.setConfirmPassword("new password");
    await flow.submitPassword();
    assert.equal(flow.step, "done");
    assert.equal(flow.verified, false);
    assert.deepEqual(flow.outcome, { phone: "+201001234567", notice: REGISTRATION_MESSAGES.passwordMaybeChanged, warning: true });
    assert.equal(flow.password, "");
    assert.equal(calls.filter(([name]) => name === "completeRecovery").length, 1);
    await flush();
    assert.equal(changed.length, 1);
  });
}

test("a throttled update keeps the grant and waits for Retry-After before sending again", async () => {
  let attempt = 0;
  const { flow, time, calls } = setup({
    completeRecovery: async () => (++attempt === 1 ? { ok: false, error: "rate_limited", retryAfter: 30 } : { ok: true, value: { otherSessionsSignedOut: true } }),
  });
  await toPassword(flow);
  flow.setPassword("new password");
  flow.setConfirmPassword("new password");
  await flow.submitPassword();
  assert.equal(flow.step, "password");
  assert.equal(flow.verified, true);
  assert.equal(flow.formError, REGISTRATION_MESSAGES.rateLimited);
  await flow.submitPassword();
  assert.equal(flow.formError, REGISTRATION_MESSAGES.cooldown);
  assert.equal(calls.filter(([name]) => name === "completeRecovery").length, 1);
  await time.advance(30_000);
  await flow.submitPassword();
  assert.equal(flow.step, "done");
  assert.equal(calls.filter(([name]) => name === "completeRecovery").length, 2);
});

test("after an unanswered update the password can't change; the retry repeats the same password", async () => {
  let attempt = 0;
  const passwords: string[] = [];
  const { flow } = setup({
    completeRecovery: async (_grant, password) => {
      passwords.push(password);
      return ++attempt === 1 ? { ok: false, error: "outcome_unknown" } : { ok: true, value: { otherSessionsSignedOut: true } };
    },
  });
  await toPassword(flow);
  flow.setPassword("new password");
  flow.setConfirmPassword("new password");
  await flow.submitPassword();
  assert.equal(flow.passwordLocked, true);
  flow.setPassword("another password");
  flow.setConfirmPassword("another password");
  assert.equal(flow.password, "new password");
  await flow.submitPassword();
  assert.deepEqual(passwords, ["new password", "new password"]);
  assert.equal(flow.step, "done");
  assert.equal(flow.passwordLocked, false);
});

test("a weak-password answer after an unanswered update unlocks the password (the ticket was unused)", async () => {
  let attempt = 0;
  const { flow } = setup({
    completeRecovery: async () => (++attempt === 1 ? { ok: false, error: "outcome_unknown" } : { ok: false, error: "weak_password" }),
  });
  await toPassword(flow);
  flow.setPassword("new password");
  flow.setConfirmPassword("new password");
  await flow.submitPassword();
  assert.equal(await flow.submitPassword(), "password");
  assert.equal(flow.passwordLocked, false);
  flow.setPassword("stronger password");
  assert.equal(flow.password, "stronger password");
});

test("verification unavailable (503) keeps the code for a retry; throttling waits for Retry-After", async () => {
  let attempt = 0;
  const { flow, time, calls } = setup({
    verifyRecoveryCode: async () =>
      ++attempt === 1
        ? { ok: false, error: "unavailable" }
        : attempt === 2
          ? { ok: false, error: "rate_limited", retryAfter: 20 }
          : { ok: true, value: { handle: "grant-1" } },
  });
  flow.setPhone("+20 100 123 4567");
  await flow.requestCode();
  flow.setCode("246810");
  await flow.verifyCode();
  assert.equal(flow.step, "code");
  assert.equal(flow.code, "246810");
  assert.equal(flow.formError, REGISTRATION_MESSAGES.unavailable);
  await flow.verifyCode();
  assert.equal(flow.formError, REGISTRATION_MESSAGES.rateLimited);
  await flow.verifyCode();
  assert.equal(flow.formError, REGISTRATION_MESSAGES.cooldown);
  assert.equal(calls.filter(([name]) => name === "verifyRecoveryCode").length, 2);
  await time.advance(20_000);
  assert.equal(await flow.verifyCode(), "password");
  const verifies = calls.filter(([name]) => name === "verifyRecoveryCode");
  assert.deepEqual(verifies[0], verifies[2]);
});

for (const error of ["network", "unavailable"] as const) {
  test(`invalid code after ${error} offers immediate replacement only for the affected challenge`, async () => {
    let attempts = 0;
    const { flow, calls } = setup({
      verifyRecoveryCode: async () => ({ ok: false, error: attempts++ === 0 ? error : "invalid_code" }),
    });
    flow.setPhone("+20 100 123 4567");
    await flow.requestCode();
    flow.setCode("246810");
    await flow.verifyCode();
    await flow.verifyCode();
    assert.equal(flow.codeError, REGISTRATION_MESSAGES.possiblyUsedCode);
    assert.equal(flow.resendAt, null);
    await flow.resendCode();
    assert.equal(calls.filter(([name]) => name === "requestRecoveryCode").length, 2);
    flow.setCode("123456");
    await flow.verifyCode();
    assert.equal(flow.codeError, REGISTRATION_MESSAGES.invalidCode);
    assert.notEqual(flow.resendAt, null);
  });
}
