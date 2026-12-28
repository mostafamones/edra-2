import assert from "node:assert/strict";
import { test } from "node:test";

import type { SignInResult } from "../../auth/session.ts";
import { rootContent } from "./rootContent.ts";
import { SIGN_IN_MESSAGES, SignInForm } from "./signInForm.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function recording(result: SignInResult | (() => Promise<SignInResult>)) {
  const calls: Array<[string, string]> = [];
  const form = new SignInForm(async (phone, password) => {
    calls.push([phone, password]);
    return typeof result === "function" ? result() : result;
  });
  return { form, calls };
}

test("empty fields are reported on submit without contacting the service", async () => {
  const { form, calls } = recording({ ok: true });
  assert.equal(form.phoneError, null);
  assert.equal(await form.submit(), "phone");
  assert.equal(form.phoneError, SIGN_IN_MESSAGES.phoneRequired);
  assert.equal(form.passwordError, SIGN_IN_MESSAGES.passwordRequired);
  assert.equal(calls.length, 0);
});

test("an invalid number is rejected; a valid one with no password focuses the password", async () => {
  const { form, calls } = recording({ ok: true });
  form.setPhone("0123");
  form.setPassword("secret");
  assert.equal(await form.submit(), "phone");
  assert.equal(form.phoneError, SIGN_IN_MESSAGES.phoneInvalid);
  assert.equal(form.passwordError, null);
  form.setPhone("010 0123 4567");
  form.setPassword("");
  assert.equal(await form.submit(), "password");
  assert.equal(form.phoneError, null);
  assert.equal(calls.length, 0);
});

test("editing a field clears its error and the form error", async () => {
  const { form } = recording({ ok: false, failure: "network" });
  await form.submit();
  form.setPhone("0");
  assert.equal(form.phoneError, null);
  assert.equal(form.passwordError, SIGN_IN_MESSAGES.passwordRequired);
  form.setPhone("01001234567");
  form.setPassword("secret");
  await form.submit();
  assert.equal(form.formError, SIGN_IN_MESSAGES.network);
  form.setPassword("secret2");
  assert.equal(form.formError, null);
});

test("submits the normalized phone and the untrimmed password", async () => {
  const { form, calls } = recording({ ok: true });
  form.setPhone("٠١٠٠١٢٣٤٥٦٧");
  form.setPassword(" pass word ");
  assert.equal(await form.submit(), null);
  assert.deepEqual(calls, [["+201001234567", " pass word "]]);
  assert.equal(form.password, "", "the password is dropped after success");
  assert.equal(form.formError, null);
});

test("failures map to copy; credential and account rejections keep the phone and clear the password", async () => {
  const cases = [
    ["invalidCredentials", SIGN_IN_MESSAGES.invalidCredentials],
    ["studentAccountRequired", SIGN_IN_MESSAGES.studentAccountRequired],
    ["sessionNotAllowed", SIGN_IN_MESSAGES.sessionNotAllowed],
    ["rateLimited", SIGN_IN_MESSAGES.rateLimited],
    ["network", SIGN_IN_MESSAGES.network],
    ["other", SIGN_IN_MESSAGES.other],
    ["unavailable", SIGN_IN_MESSAGES.other],
    ["cancelled", null],
  ] as const;
  for (const [failure, message] of cases) {
    const { form } = recording({ ok: false, failure });
    form.setPhone("01001234567");
    form.setPassword("secret");
    const focus = await form.submit();
    assert.equal(form.formError, message, failure);
    assert.equal(form.submitting, false);
    assert.equal(form.phone, "01001234567");
    if (failure === "invalidCredentials") {
      assert.equal(focus, "password");
      assert.equal(form.password, "");
    } else if (failure === "studentAccountRequired" || failure === "sessionNotAllowed") {
      assert.equal(focus, null);
      assert.equal(form.password, "");
    } else {
      assert.equal(focus, null);
      assert.equal(form.password, "secret");
    }
  }
  const { form } = recording(() => Promise.reject(new Error("boom")));
  form.setPhone("01001234567");
  form.setPassword("secret");
  await form.submit();
  assert.equal(form.formError, SIGN_IN_MESSAGES.other);
});

test("a repeated submit while one is in flight does nothing", async () => {
  const gate = deferred<SignInResult>();
  const { form, calls } = recording(() => gate.promise);
  form.setPhone("01001234567");
  form.setPassword("secret");
  const first = form.submit();
  assert.equal(form.submitting, true);
  assert.equal(await form.submit(), null);
  gate.resolve({ ok: true });
  await first;
  assert.equal(calls.length, 1);
});

test("a result arriving after the screen closed is ignored and the password is dropped", async () => {
  const gate = deferred<SignInResult>();
  const { form } = recording(() => gate.promise);
  form.setPhone("01001234567");
  form.setPassword("secret");
  const pending = form.submit();
  form.dispose();
  assert.equal(form.password, "");
  gate.resolve({ ok: false, failure: "invalidCredentials" });
  assert.equal(await pending, null);
  assert.equal(form.formError, null);
});

test("the root shows sign-in, the landing or session status by state", () => {
  assert.equal(rootContent("signedOut", false), "signIn");
  assert.equal(rootContent("ending", true), "signIn");
  assert.equal(rootContent("authenticated", false), "signedIn");
  for (const state of ["unconfigured", "restoring", "restoreFailed", "ending"] as const) {
    assert.equal(rootContent(state, false), "status", state);
  }
});
