import assert from "node:assert/strict";
import { test } from "node:test";

import type { RegistrationService, SignupStatus } from "../../auth/registration.ts";
import type { SignInResult } from "../../auth/session.ts";
import { CreateAccountFlow, SIGNUP_POLL_MS } from "./createAccountFlow.ts";
import { START, challenge, deferred, fakeClock, flush, scriptedService } from "./testSupport.ts";
import { REGISTRATION_MESSAGES } from "./validation.ts";

function setup(overrides: Partial<RegistrationService> = {}, signInResult: SignInResult = { ok: true }) {
  const time = fakeClock();
  const scripted = scriptedService(overrides);
  const signIns: Array<[string, string]> = [];
  const opened: string[] = [];
  const flow = new CreateAccountFlow({
    service: scripted.service,
    clock: time.clock,
    signIn: async (phone, password) => {
      signIns.push([phone, password]);
      return signInResult;
    },
    openLink: async (url) => void opened.push(url),
  });
  return { flow, time, signIns, opened, ...scripted };
}

function fill(flow: CreateAccountFlow, values: Partial<Record<"first" | "last" | "phone" | "password", string>> = {}) {
  flow.setFirstName(values.first ?? " Maya ");
  flow.setLastName(values.last ?? "Hassan");
  flow.setPhone(values.phone ?? "0100 123 4567");
  flow.setPassword(values.password ?? "correct horse");
}

/** Reads answer from a list; the last one repeats. */
function statuses(...values: SignupStatus[]): Partial<RegistrationService> {
  let index = 0;
  return { readSignup: async () => ({ ok: true, value: values[Math.min(index++, values.length - 1)]! }) };
}

test("the form validates names, number and the new-password policy before contacting the service", async () => {
  const { flow, calls } = setup();
  assert.equal(await flow.submit(), "firstName");
  assert.equal(flow.firstNameError, REGISTRATION_MESSAGES.firstNameRequired);
  assert.equal(flow.lastNameError, REGISTRATION_MESSAGES.lastNameRequired);
  assert.equal(flow.phoneError, REGISTRATION_MESSAGES.phoneRequired);
  assert.equal(flow.passwordError, REGISTRATION_MESSAGES.passwordRequired);

  fill(flow, { first: "x".repeat(51), phone: "0123", password: "short" });
  assert.equal(await flow.submit(), "firstName");
  assert.equal(flow.firstNameError, REGISTRATION_MESSAGES.nameTooLong);
  assert.equal(flow.phoneError, REGISTRATION_MESSAGES.phoneInvalid);
  assert.equal(flow.passwordError, REGISTRATION_MESSAGES.passwordShort);

  fill(flow, { password: "x".repeat(73) });
  assert.equal(await flow.submit(), "password");
  assert.equal(flow.passwordError, REGISTRATION_MESSAGES.passwordLong);
  flow.setPassword("        "); // eight spaces: passwords are never trimmed
  assert.equal(flow.passwordError, null);
  assert.equal(calls.length, 0);
});

test("a WhatsApp challenge opens for the normalized number and full name, then completes and signs in", async () => {
  const { flow, time, calls, names, signIns, opened } = setup(statuses("pending", "verified"));
  fill(flow);
  flow.setActive(true);
  assert.equal(await flow.submit(), null);
  assert.deepEqual(calls[0], ["startSignup", { phone: "+201001234567", firstName: "Maya", lastName: "Hassan" }]);
  assert.equal(flow.step, "whatsapp");
  assert.equal(flow.whatsapp, "waiting");
  assert.equal(flow.verifyingPhone, "+201001234567");
  assert.equal(flow.expiresAt, START + 10 * 60_000);

  await flow.openWhatsApp();
  assert.deepEqual(opened, [challenge().link]);

  await time.advance(SIGNUP_POLL_MS); // pending
  assert.equal(flow.whatsapp, "waiting");
  await time.advance(SIGNUP_POLL_MS); // verified → complete → sign in
  assert.deepEqual(names(), ["startSignup", "readSignup", "readSignup", "completeSignup"]);
  assert.deepEqual(calls[1], ["readSignup", { id: "c-1", claim: "claim-secret-1" }]);
  assert.deepEqual(calls[3], ["completeSignup", { id: "c-1", claim: "claim-secret-1", password: "correct horse" }]);
  assert.deepEqual(signIns, [["+201001234567", "correct horse"]]);
  assert.equal(flow.step, "done");
  assert.deepEqual(flow.outcome, { kind: "signedIn" });
  assert.equal(flow.password, "");
  assert.equal(time.pending, 0);
});

test("checks run only while active, and resume at once when the app returns from WhatsApp", async () => {
  const { flow, time, names } = setup(statuses("pending", "verified"));
  fill(flow);
  flow.setActive(true);
  await flow.submit();
  flow.setActive(false); // switched to WhatsApp
  await time.advance(SIGNUP_POLL_MS * 5);
  assert.deepEqual(names(), ["startSignup"]);
  flow.setActive(true); // back in the app: immediate check
  await flush();
  assert.deepEqual(names(), ["startSignup", "readSignup"]);
  await time.advance(SIGNUP_POLL_MS);
  assert.equal(flow.step, "done");
});

test("failing checks keep waiting, say so after two, and clear once a check succeeds", async () => {
  let fail = 2;
  const { flow, time } = setup({
    readSignup: async () => (fail-- > 0 ? { ok: false, error: "network" } : { ok: true, value: "pending" }),
  });
  fill(flow);
  flow.setActive(true);
  await flow.submit();
  await time.advance(SIGNUP_POLL_MS);
  assert.equal(flow.offline, false);
  await time.advance(SIGNUP_POLL_MS);
  assert.equal(flow.offline, true);
  assert.equal(flow.whatsapp, "waiting");
  await time.advance(SIGNUP_POLL_MS);
  assert.equal(flow.offline, false);
  assert.equal(flow.whatsapp, "waiting");
});

test("a link past expiry plus the delivery grace expires locally without another check", async () => {
  const { flow, time, names } = setup({ readSignup: async () => ({ ok: false, error: "network" }) });
  fill(flow);
  await flow.submit();
  flow.setActive(false);
  await time.advance(16 * 60_000);
  flow.setActive(true);
  await flush();
  assert.deepEqual(names(), ["startSignup"]);
  assert.equal(flow.whatsapp, "restart");
  assert.equal(flow.formError, REGISTRATION_MESSAGES.linkExpired);
});

for (const [status, state, message] of [
  ["expired", "restart", REGISTRATION_MESSAGES.linkExpired],
  ["locked", "restart", REGISTRATION_MESSAGES.locked],
  ["superseded", "restart", REGISTRATION_MESSAGES.superseded],
  ["not_found", "restart", REGISTRATION_MESSAGES.notFound],
] as const) {
  test(`challenge status ${status} stops checking and offers ${state}`, async () => {
    const { flow, time } = setup(statuses(status));
    fill(flow);
    flow.setActive(true);
    await flow.submit();
    await time.advance(SIGNUP_POLL_MS);
    assert.equal(flow.whatsapp, state);
    assert.equal(flow.formError, message);
    assert.equal(time.pending, 0);
  });
}

test("a new link waits for the service's retry time and replaces the old challenge", async () => {
  let started = 0;
  const { flow, time, calls } = setup({
    ...statuses("expired", "pending"),
    startSignup: async () => ({ ok: true, value: challenge({ id: `c-${++started}`, claim: `claim-${started}` }) }),
  });
  fill(flow);
  flow.setActive(true);
  await flow.submit();
  await time.advance(SIGNUP_POLL_MS);
  assert.equal(flow.whatsapp, "restart");
  await flow.newLink(); // before retryAt (15 s): ignored
  assert.equal(calls.filter(([name]) => name === "startSignup").length, 1);
  await time.advance(15_000);
  await flow.newLink();
  assert.equal(flow.whatsapp, "waiting");
  assert.deepEqual(calls.filter(([name]) => name === "startSignup").at(-1), ["startSignup", { phone: "+201001234567", firstName: "Maya", lastName: "Hassan" }]);
  await time.advance(SIGNUP_POLL_MS);
  assert.deepEqual(calls.at(-1), ["readSignup", { id: "c-2", claim: "claim-2" }]);
});

for (const [error, state] of [
  ["already_registered", "signInInstead"],
  ["conflict", "blocked"],
  ["superseded", "restart"],
] as const) {
  test(`completion refused with ${error} shows ${state} and never signs in`, async () => {
    const { flow, time, signIns } = setup({ ...statuses("verified"), completeSignup: async () => ({ ok: false, error }) });
    fill(flow);
    flow.setActive(true);
    await flow.submit();
    await time.advance(SIGNUP_POLL_MS);
    assert.equal(flow.whatsapp, state);
    assert.equal(signIns.length, 0);
  });
}

test("a transient completion failure retries the same completion", async () => {
  let attempts = 0;
  const { flow, time, calls } = setup({
    ...statuses("verified"),
    completeSignup: async () => (++attempts === 1 ? { ok: false, error: "unavailable" } : { ok: true, value: { phone: "+201001234567" } }),
  });
  fill(flow);
  flow.setActive(true);
  await flow.submit();
  await time.advance(SIGNUP_POLL_MS);
  assert.equal(flow.whatsapp, "retry");
  assert.equal(flow.formError, REGISTRATION_MESSAGES.unavailable);
  await flow.retry();
  const completions = calls.filter(([name]) => name === "completeSignup");
  assert.equal(completions.length, 2);
  assert.deepEqual(completions[0], completions[1]);
  assert.equal(flow.step, "done");
});

test("a refused password keeps the verified challenge and completes with a new one", async () => {
  let attempts = 0;
  const { flow, time, calls, signIns } = setup({
    ...statuses("verified"),
    completeSignup: async () => (++attempts === 1 ? { ok: false, error: "weak_password" } : { ok: true, value: { phone: "+201001234567" } }),
  });
  fill(flow);
  flow.setActive(true);
  await flow.submit();
  await time.advance(SIGNUP_POLL_MS);
  assert.equal(flow.step, "password");
  assert.equal(flow.password, "");
  assert.equal(flow.passwordError, REGISTRATION_MESSAGES.weakPassword);
  flow.setPassword("short");
  assert.equal(await flow.submitPassword(), "password");
  flow.setPassword("a much better one");
  await flow.submitPassword();
  assert.deepEqual(calls.at(-1), ["completeSignup", { id: "c-1", claim: "claim-secret-1", password: "a much better one" }]);
  assert.deepEqual(signIns, [["+201001234567", "a much better one"]]);
});

test("if sign-in doesn't finish after creation, sign-in continues with the number and a notice", async () => {
  const { flow, time } = setup(statuses("verified"), { ok: false, failure: "network" });
  fill(flow);
  flow.setActive(true);
  await flow.submit();
  await time.advance(SIGNUP_POLL_MS);
  assert.deepEqual(flow.outcome, { kind: "signIn", phone: "+201001234567", notice: REGISTRATION_MESSAGES.accountCreated });
  assert.equal(flow.password, "");
});

test("start refusals stay on the form with their message", async () => {
  for (const [error, message] of [
    ["cooldown", REGISTRATION_MESSAGES.cooldown],
    ["rate_limited", REGISTRATION_MESSAGES.rateLimited],
    ["unavailable", REGISTRATION_MESSAGES.unavailable],
    ["network", REGISTRATION_MESSAGES.network],
  ] as const) {
    const { flow } = setup({ startSignup: async () => ({ ok: false, error }) });
    fill(flow);
    await flow.submit();
    assert.equal(flow.step, "form");
    assert.equal(flow.formError, message);
  }
  const { flow } = setup({ startSignup: async () => Promise.reject(new Error("boom")) });
  fill(flow);
  await flow.submit();
  assert.equal(flow.formError, REGISTRATION_MESSAGES.network);
});

test("use_code falls back to the outbound code signup, with resend cooldown and code errors", async () => {
  const codes = ["111111", "000000"];
  const { flow, time, calls, signIns } = setup({
    startSignup: async () => ({ ok: false, error: "use_code" }),
    verifySignupCode: async ({ code }) =>
      code === codes[0] ? { ok: false, error: "invalid_code" } : code === codes[1] ? { ok: false, error: "expired_code" } : { ok: true, value: null },
  });
  fill(flow);
  assert.equal(await flow.submit(), "code");
  assert.deepEqual(calls[1], ["startCodeSignup", { phone: "+201001234567", fullName: "Maya Hassan", password: "correct horse" }]);
  assert.equal(flow.step, "code");
  assert.equal(flow.resendAt, START + 60_000);

  assert.equal(await flow.verifyCode(), "code");
  assert.equal(flow.codeError, REGISTRATION_MESSAGES.codeRequired);
  flow.setCode("١١١ ١١١"); // Arabic-Indic digits and a space
  assert.equal(flow.code, "111111");
  assert.equal(await flow.verifyCode(), "code");
  assert.equal(flow.codeError, REGISTRATION_MESSAGES.invalidCode);
  assert.equal(flow.code, "");
  flow.setCode("000000");
  await flow.verifyCode();
  assert.equal(flow.codeError, REGISTRATION_MESSAGES.expiredCode);

  await flow.resendCode(); // still cooling down
  assert.equal(calls.filter(([name]) => name === "resendSignupCode").length, 0);
  await time.advance(60_000);
  await flow.resendCode();
  assert.equal(flow.notice, REGISTRATION_MESSAGES.codeResent);
  assert.equal(flow.resendAt, START + 120_000);

  flow.setCode("246810");
  await flow.verifyCode();
  assert.deepEqual(calls.at(-1), ["verifySignupCode", { phone: "+201001234567", code: "246810" }]);
  assert.deepEqual(signIns, [["+201001234567", "correct horse"]]);
  assert.deepEqual(flow.outcome, { kind: "signedIn" });
});

test("code fallback refusals stay on the form; an existing account suggests signing in", async () => {
  const { flow } = setup({
    startSignup: async () => ({ ok: false, error: "use_code" }),
    startCodeSignup: async () => ({ ok: false, error: "already_registered" }),
  });
  fill(flow);
  await flow.submit();
  assert.equal(flow.step, "form");
  assert.equal(flow.formError, REGISTRATION_MESSAGES.alreadyRegistered);
  assert.equal(flow.signInSuggested, true);
  flow.signInInstead();
  assert.deepEqual(flow.outcome, { kind: "signIn", phone: "+201001234567", notice: null });
});

test("back from verification abandons the challenge; late results are ignored", async () => {
  const read = deferred<{ ok: true; value: SignupStatus }>();
  const { flow, time, names } = setup({ readSignup: () => read.promise });
  fill(flow);
  flow.setActive(true);
  await flow.submit();
  await time.advance(SIGNUP_POLL_MS); // a check is in flight
  assert.equal(flow.back(), true);
  assert.equal(flow.step, "form");
  assert.equal(flow.firstName, " Maya "); // details are kept for another try
  assert.equal(flow.verifyingPhone, null);
  read.resolve({ ok: true, value: "verified" });
  await flush();
  assert.deepEqual(names(), ["startSignup", "readSignup"]);
  assert.equal(flow.step, "form");
  assert.equal(time.pending, 0);
  assert.equal(flow.back(), false); // back from the form closes the flow
});

test("back does nothing while the account is being created", async () => {
  const completion = deferred<{ ok: true; value: { phone: string } }>();
  const { flow, time } = setup({ ...statuses("verified"), completeSignup: () => completion.promise });
  fill(flow);
  flow.setActive(true);
  await flow.submit();
  await time.advance(SIGNUP_POLL_MS);
  assert.equal(flow.whatsapp, "verified");
  assert.equal(flow.back(), true);
  assert.equal(flow.step, "whatsapp");
  completion.resolve({ ok: true, value: { phone: "+201001234567" } });
  await flush();
  assert.equal(flow.step, "done");
});

test("disposal drops the password and code and ignores late results", async () => {
  const start = deferred<{ ok: true; value: ReturnType<typeof challenge> }>();
  const { flow, time, names } = setup({ startSignup: () => start.promise });
  fill(flow);
  flow.setActive(true);
  const submitted = flow.submit();
  flow.dispose();
  start.resolve({ ok: true, value: challenge() });
  await submitted;
  await time.advance(SIGNUP_POLL_MS * 3);
  assert.equal(flow.password, "");
  assert.equal(flow.step, "form");
  assert.deepEqual(names(), ["startSignup"]);
});

test("repeated taps submit once", async () => {
  const start = deferred<{ ok: true; value: ReturnType<typeof challenge> }>();
  const { flow, names } = setup({ startSignup: () => start.promise });
  fill(flow);
  const first = flow.submit();
  await flow.submit();
  await flow.submit();
  start.resolve({ ok: true, value: challenge() });
  await first;
  assert.deepEqual(names(), ["startSignup"]);
});

test("only a wa.me link from the service is opened", async () => {
  const { flow, opened } = setup({ startSignup: async () => ({ ok: true, value: challenge({ link: "https://evil.example/wa.me/1" }) }) });
  fill(flow);
  await flow.submit();
  await flow.openWhatsApp();
  assert.deepEqual(opened, []);
  assert.equal(flow.formError, REGISTRATION_MESSAGES.unavailable);
});

test("after back or disposal no claim, password or code remains in memory", async () => {
  const { flow } = setup({ startSignup: async () => ({ ok: false, error: "use_code" }) });
  fill(flow);
  await flow.submit();
  flow.setCode("987");
  assert.equal(flow.back(), true);
  assert.ok(!JSON.stringify(flow).includes("987"));

  const second = setup();
  fill(second.flow, { password: "correct horse" });
  await second.flow.submit();
  assert.ok(JSON.stringify(second.flow).includes("claim-secret-1"));
  second.flow.dispose();
  const serialized = JSON.stringify(second.flow);
  assert.ok(!serialized.includes("claim-secret-1"));
  assert.ok(!serialized.includes("correct horse"));
});

test("a number handed over from sign-in prefills the form", () => {
  const time = fakeClock();
  const flow = new CreateAccountFlow({
    service: scriptedService().service,
    clock: time.clock,
    signIn: async () => ({ ok: true }),
    openLink: async () => {},
    initialPhone: "1001234567",
  });
  assert.equal(flow.phone, "1001234567");
});

test("a completed challenge (its completion answer was lost) signs in with the password in memory", async () => {
  const { flow, time, signIns, names } = setup({
    ...statuses("completed"),
    completeSignup: async () => ({ ok: false, error: "completed" }),
  });
  fill(flow);
  flow.setActive(true);
  await flow.submit();
  await time.advance(SIGNUP_POLL_MS);
  assert.deepEqual(names(), ["startSignup", "readSignup", "completeSignup"]);
  assert.deepEqual(signIns, [["+201001234567", "correct horse"]]);
  assert.deepEqual(flow.outcome, { kind: "signedIn" });
  assert.equal(flow.password, "");
});

test("a completion retried after an unknown outcome signs in when the server reports it completed", async () => {
  let attempts = 0;
  const { flow, time, signIns } = setup({
    ...statuses("verified"),
    completeSignup: async () => (++attempts === 1 ? { ok: false, error: "network" } : { ok: false, error: "completed" }),
  });
  fill(flow);
  flow.setActive(true);
  await flow.submit();
  await time.advance(SIGNUP_POLL_MS);
  assert.equal(flow.whatsapp, "retry");
  await flow.retry();
  assert.deepEqual(signIns, [["+201001234567", "correct horse"]]);
  assert.equal(flow.step, "done");
});

test("a throttled start blocks another start until Retry-After passes", async () => {
  let starts = 0;
  const { flow, time } = setup({
    startSignup: async () => (++starts === 1 ? { ok: false, error: "cooldown", retryAfter: 15 } : { ok: true, value: challenge() }),
  });
  fill(flow);
  await flow.submit();
  assert.equal(flow.formError, REGISTRATION_MESSAGES.cooldown);
  await flow.submit();
  assert.equal(starts, 1);
  await time.advance(15_000);
  await flow.submit();
  assert.equal(starts, 2);
  assert.equal(flow.step, "whatsapp");
});

test("back aborts the attempt's requests", async () => {
  const pending = deferred<{ ok: true; value: SignupStatus }>();
  const { flow, time, signals } = setup({ readSignup: () => pending.promise });
  fill(flow);
  flow.setActive(true);
  await flow.submit();
  await time.advance(SIGNUP_POLL_MS);
  const signal = signals.at(-1);
  assert.equal(signal?.aborted, false);
  assert.equal(flow.back(), true);
  assert.equal(signal?.aborted, true);
  pending.resolve({ ok: true, value: "verified" });
  await flush();
  assert.equal(flow.step, "form");
});

function codeSetup(verify: RegistrationService["verifySignupCode"], signInResult: SignInResult) {
  return setup({ startSignup: async () => ({ ok: false, error: "use_code" }), verifySignupCode: verify }, signInResult);
}

async function toCode(flow: CreateAccountFlow) {
  fill(flow);
  await flow.submit();
  flow.setCode("246810");
}

test("a lost code-check answer is settled by a password sign-in", async () => {
  const { flow, signIns } = codeSetup(async () => ({ ok: false, error: "network" }), { ok: true });
  await toCode(flow);
  await flow.verifyCode();
  assert.deepEqual(signIns, [["+201001234567", "correct horse"]]);
  assert.deepEqual(flow.outcome, { kind: "signedIn" });
  assert.equal(flow.password, "");
});

for (const failure of ["phoneNotConfirmed", "network", "other", "rateLimited"] as const) {
  test(`a lost code-check answer with sign-in ${failure} keeps the code step and claims nothing`, async () => {
    const { flow, signIns } = codeSetup(async () => ({ ok: false, error: "unavailable" }), { ok: false, failure });
    await toCode(flow);
    await flow.verifyCode();
    assert.equal(signIns.length, 1);
    assert.equal(flow.step, "code");
    assert.equal(flow.outcome, null);
    assert.equal(flow.busy, false);
    assert.equal(flow.password, "correct horse");
    assert.equal(flow.code, "246810");
    assert.equal(flow.formError, failure === "phoneNotConfirmed" ? REGISTRATION_MESSAGES.codeUnconfirmed : REGISTRATION_MESSAGES.unavailable);
  });
}

test("refused credentials after the code guide to the original password or recovery", async () => {
  for (const verify of [async () => ({ ok: true, value: null }) as const, async () => ({ ok: false, error: "network" }) as const]) {
    const { flow } = codeSetup(verify, { ok: false, failure: "invalidCredentials" });
    await toCode(flow);
    await flow.verifyCode();
    assert.deepEqual(flow.outcome, { kind: "signIn", phone: "+201001234567", notice: REGISTRATION_MESSAGES.originalPassword });
    assert.equal(flow.password, "");
  }
});

test("a cancelled code reconciliation ignores its late sign-in", async () => {
  const pending = deferred<SignInResult>();
  const time = fakeClock();
  const { service } = scriptedService({ startSignup: async () => ({ ok: false, error: "use_code" }), verifySignupCode: async () => ({ ok: false, error: "network" }) });
  const flow = new CreateAccountFlow({ service, clock: time.clock, signIn: () => pending.promise, openLink: async () => {} });
  await toCode(flow);
  const verifying = flow.verifyCode();
  await flush();
  assert.equal(flow.back(), true);
  pending.resolve({ ok: true });
  await verifying;
  assert.equal(flow.step, "form");
  assert.equal(flow.outcome, null);
  assert.equal(flow.code, "");
});

test("a challenge refused as an invalid request restarts instead of retrying", async () => {
  const completing = setup({ ...statuses("verified"), completeSignup: async () => ({ ok: false, error: "invalid_request" }) });
  fill(completing.flow);
  completing.flow.setActive(true);
  await completing.flow.submit();
  await completing.time.advance(SIGNUP_POLL_MS);
  assert.equal(completing.flow.whatsapp, "restart");
  assert.equal(completing.flow.formError, REGISTRATION_MESSAGES.notFound);
  await completing.flow.retry();
  assert.equal(completing.calls.filter(([name]) => name === "completeSignup").length, 1);

  const reading = setup({ readSignup: async () => ({ ok: false, error: "invalid_request" }) });
  fill(reading.flow);
  reading.flow.setActive(true);
  await reading.flow.submit();
  await reading.time.advance(SIGNUP_POLL_MS);
  assert.equal(reading.flow.whatsapp, "restart");
  await reading.time.advance(SIGNUP_POLL_MS * 5);
  assert.equal(reading.calls.filter(([name]) => name === "readSignup").length, 1);
  assert.equal(reading.time.pending, 0);
});
