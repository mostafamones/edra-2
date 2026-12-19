import assert from "node:assert/strict";
import { test } from "node:test";

import { formatEgyptianPhone } from "../../auth/phone.ts";
import { isWhatsAppLink, parseTime } from "../../auth/registration.ts";
import { PreviewRegistrationService } from "../../dev/previewRegistration.ts";
import { PREVIEW_REGISTRATION } from "../../dev/samples.ts";
import { SIGN_IN_MESSAGES, SignInForm } from "../auth/signInForm.ts";
import { AuthHandoff } from "./handoff.ts";
import { codeInput, fullName, nameError, newPasswordError, REGISTRATION_MESSAGES } from "./validation.ts";

test("validation mirrors the web signup and new-password rules", () => {
  assert.equal(nameError("  ", "first"), REGISTRATION_MESSAGES.firstNameRequired);
  assert.equal(nameError("مريم", "last"), null);
  assert.equal(nameError("x".repeat(50), "first"), null);
  assert.equal(nameError("x".repeat(51), "first"), REGISTRATION_MESSAGES.nameTooLong);
  assert.equal(newPasswordError("1234567"), REGISTRATION_MESSAGES.passwordShort);
  assert.equal(newPasswordError("12345678"), null);
  assert.equal(newPasswordError("x".repeat(73)), REGISTRATION_MESSAGES.passwordLong);
  assert.equal(fullName(" Maya ", " Hassan "), "Maya Hassan");
  assert.equal(codeInput("۱۲۳-٤٥٦ 789"), "123456");
});

test("only wa.me click-to-chat links are accepted, and times parse strictly", () => {
  assert.equal(isWhatsAppLink("https://wa.me/201000000000?text=EDRA-A-ABCDEFGHJKLM"), true);
  assert.equal(isWhatsAppLink("https://wa.me/201000000000"), true);
  for (const link of ["http://wa.me/2010", "https://wa.me.evil.example/2010000000", "https://evil.example/?u=https://wa.me/201", "whatsapp://send?phone=20", "https://wa.me/abc"]) {
    assert.equal(isWhatsAppLink(link), false, link);
  }
  assert.equal(parseTime("2026-12-15T10:00:00Z"), Date.parse("2026-12-15T10:00:00Z"));
  assert.equal(parseTime("soon"), null);
});

test("phones display in groups", () => {
  assert.equal(formatEgyptianPhone("+201001234567"), "+20 100 123 4567");
  assert.equal(formatEgyptianPhone("other"), "other");
});

test("the hand-off carries a phone and notice once, as national digits", () => {
  const handoff = new AuthHandoff();
  let notified = 0;
  handoff.subscribe(() => (notified += 1));
  handoff.offerSignIn({ phone: "+201001234567", notice: { message: "done", warning: false } });
  assert.equal(notified, 1);
  assert.deepEqual(handoff.takeSignIn(), { phone: "1001234567", notice: { message: "done", warning: false } });
  assert.equal(handoff.takeSignIn(), null);
  handoff.offerCreateAccount({ phone: "+201001234567" });
  handoff.clear();
  assert.equal(handoff.takeCreateAccount(), null);
});

test("sign-in reports an unverified number explicitly and clears the password", async () => {
  const form = new SignInForm(async () => ({ ok: false, failure: "phoneNotConfirmed" }));
  form.setPhone("01001234567");
  form.setPassword("secret");
  assert.equal(await form.submit(), null);
  assert.equal(form.verificationRequired, true);
  assert.equal(form.formError, SIGN_IN_MESSAGES.phoneNotConfirmed);
  assert.equal(form.password, "");
  form.setPhone("01001234568");
  assert.equal(form.verificationRequired, false);
});

test("a prefill sets the number and notice; the next submit clears the notice", async () => {
  const form = new SignInForm(async () => ({ ok: false, failure: "network" }));
  form.setPassword("left over");
  form.prefill("1001234567", { message: REGISTRATION_MESSAGES.passwordUpdated, warning: false });
  assert.equal(form.phone, "1001234567");
  assert.equal(form.password, "");
  assert.deepEqual(form.notice, { message: REGISTRATION_MESSAGES.passwordUpdated, warning: false });
  form.setPassword("new password");
  await form.submit();
  assert.equal(form.notice, null);
});

test("the development preview service is deterministic and never succeeds without the message", async () => {
  const service = new PreviewRegistrationService({ delayMs: 0, now: () => Date.parse("2026-12-15T10:00:00Z") });
  assert.deepEqual(await service.startSignup({ phone: "+201000000000", firstName: "A", lastName: "B" }), { ok: false, error: "use_code" });
  const started = await service.startSignup({ phone: "+201001234567", firstName: "A", lastName: "B" });
  assert.ok(started.ok);
  const { id, claim, link } = started.value;
  assert.ok(isWhatsAppLink(link));
  assert.ok(link.includes(PREVIEW_REGISTRATION.whatsappNumber));
  assert.deepEqual(await service.readSignup({ id, claim: "wrong" }), { ok: true, value: "not_found" });
  assert.deepEqual(await service.readSignup({ id, claim }), { ok: true, value: "pending" });
  assert.deepEqual(await service.completeSignup({ id, claim, password: "x".repeat(8) }), { ok: false, error: "pending" });
  await service.open(link);
  assert.deepEqual(await service.readSignup({ id, claim }), { ok: true, value: "verified" });
  assert.deepEqual(await service.completeSignup({ id, claim, password: "x".repeat(8) }), { ok: true, value: { phone: "+201001234567" } });
  assert.deepEqual(await service.completeSignup({ id, claim, password: "x".repeat(8) }), { ok: false, error: "completed" });

  const grant = await service.verifyRecoveryCode({ phone: "+201001234567", code: PREVIEW_REGISTRATION.validCode });
  assert.ok(grant.ok);
  await service.discardRecovery(grant.value);
  assert.deepEqual(await service.completeRecovery(grant.value, "new password"), { ok: false, error: "session_expired" });
});
