import assert from "node:assert/strict";
import { test } from "node:test";

import type { IdempotencyKey } from "../../../api/client.ts";
import type { AccessCall, AccessGrant, AccessResult, LessonAccessService } from "../../../api/lessonAccess.ts";
import { AccountScope } from "../../../core/scope.ts";
import { deferred, fakeClock, flush, START } from "../../registration/testSupport.ts";
import { LessonAccessFlow, type RereadCause } from "./accessFlow.ts";
import { accessOffer, accessTime, couponCode, extensionEndsAt, sameCoupon, type LessonAccessInput, type LessonPrerequisite } from "./accessModel.ts";
import { ACCESS_MESSAGES, extensionTerms, extensionUsedMessage, prerequisiteLabel } from "./messages.ts";

const ACADEMY = "8f1d2c3b-1111-4222-8333-444455556666";
const LESSON = "1b7a4e1c-2222-4333-8444-555566667777";
const OTHER_LESSON = "2b7a4e1c-2222-4333-8444-555566667777";

const prerequisite = (satisfied: boolean, extra: Partial<LessonPrerequisite> = {}): LessonPrerequisite => ({
  kind: "access",
  lessonId: OTHER_LESSON,
  lessonTitle: "Measuring g",
  assessmentId: null,
  title: "Measuring g",
  satisfied,
  ...extra,
});

const expired = (extra: Partial<LessonAccessInput> = {}): LessonAccessInput => ({
  academyId: ACADEMY,
  academyName: "Newton Academy",
  academyAccess: "active",
  yearLabel: "2026–27",
  lessonId: LESSON,
  title: "Centripetal acceleration",
  state: "expired",
  lockReason: null,
  access: { status: "expired", expiresAt: "2026-12-14T18:00:00.000Z" },
  couponType: "Regular",
  extensionAvailable: true,
  prerequisitesMet: true,
  prerequisites: [],
  ...extra,
});

const locked = (extra: Partial<LessonAccessInput> = {}): LessonAccessInput =>
  expired({ state: "locked", lockReason: "access", access: { status: "locked", expiresAt: null }, ...extra });

const active = (extra: Partial<LessonAccessInput> = {}): LessonAccessInput =>
  expired({ state: "start", access: { status: "active", expiresAt: "2026-12-17T10:00:00.000Z" }, ...extra });

const grant = (key: string): AccessGrant => ({ id: key, issuedAt: new Date(START).toISOString(), expiresAt: "2026-12-17T10:00:00.000Z", previousExpiry: null });

/** A scripted service: each call takes the next reply (a result or a deferred one) and records what it sent. */
function service(replies: (AccessResult | "grant" | Promise<AccessResult>)[]) {
  let keys = 0;
  const calls: { action: "coupon" | "extension"; key: string; code?: string; lessonId: string }[] = [];
  const reply = (call: AccessCall): Promise<AccessResult> => {
    const next = replies.shift() ?? "grant";
    return Promise.resolve(next === "grant" ? { ok: true as const, grant: grant(call.key) } : next);
  };
  const value: LessonAccessService = {
    newKey: () => `00000000-0000-4000-8000-00000000000${(keys += 1)}` as IdempotencyKey,
    redeemCoupon: (call) => {
      calls.push({ action: "coupon", key: call.key, code: call.code, lessonId: call.lessonId });
      return reply(call);
    },
    extend: (call) => {
      calls.push({ action: "extension", key: call.key, lessonId: call.lessonId });
      return reply(call);
    },
  };
  return { service: value, calls };
}

function flowFor(input: LessonAccessInput, replies: Parameters<typeof service>[0] = []) {
  const s = service(replies);
  const clock = fakeClock();
  const granted: AccessGrant[] = [];
  const rereads: RereadCause[] = [];
  const scope = new AccountScope("user-1");
  const flow = new LessonAccessFlow({
    service: s.service,
    scope,
    input,
    clock: clock.clock,
    callbacks: { onGranted: (value) => granted.push(value), onReread: (cause) => rereads.push(cause) },
  });
  return { flow, calls: s.calls, clock, granted, rereads, scope };
}

const fail = (failure: Extract<AccessResult, { ok: false }>["failure"]): AccessResult => ({ ok: false, failure });

// ---------------------------------------------------------------------------------------------------------
// Offers

test("offers follow the server's state: active, upcoming and the required-order lock offer nothing", () => {
  assert.deepEqual(accessOffer(active()), { kind: "none" });
  assert.deepEqual(accessOffer(expired({ state: "upcoming" })), { kind: "none" });
  assert.deepEqual(accessOffer(locked({ lockReason: "lesson_order", access: { status: "active", expiresAt: null } })), { kind: "none" });
});

test("expired offers the extension only while unused and the requirements are met", () => {
  const at = "2026-12-14T18:00:00.000Z";
  assert.deepEqual(accessOffer(expired()), { kind: "extension", expiredAt: at });
  assert.deepEqual(accessOffer(expired({ extensionAvailable: false })), { kind: "extension_used", expiredAt: at });
  const missing = [prerequisite(false)];
  assert.deepEqual(accessOffer(expired({ prerequisitesMet: false, prerequisites: [prerequisite(true), ...missing] })), {
    kind: "prerequisites",
    missing,
    expiredAt: at,
  });
});

test("never granted offers a coupon only with a type and met requirements; otherwise the lock or the requirements", () => {
  assert.deepEqual(accessOffer(locked()), { kind: "coupon", couponType: "Regular" });
  assert.deepEqual(accessOffer(locked({ couponType: null })), { kind: "locked" });
  assert.equal(accessOffer(locked({ prerequisitesMet: false, prerequisites: [prerequisite(false)] })).kind, "prerequisites");
});

test("revoked offers no extension, and an academy that can't learn offers nothing", () => {
  assert.deepEqual(accessOffer(expired({ state: "revoked", access: { status: "revoked", expiresAt: null } })), { kind: "revoked" });
  assert.deepEqual(accessOffer(locked({ academyAccess: "not_started" })), { kind: "academy", access: "not_started" });
  assert.deepEqual(accessOffer(expired({ academyAccess: "suspended" })), { kind: "academy", access: "suspended" });
});

test("coupon codes are trimmed and uppercased; obviously wrong entries never reach the server", () => {
  assert.deepEqual(couponCode("  reg-ab7k-9m3r "), { ok: true, code: "REG-AB7K-9M3R" });
  assert.deepEqual(couponCode("ab7k 9m3r"), { ok: true, code: "AB7K 9M3R" });
  assert.deepEqual(couponCode("   "), { ok: false, error: "empty" });
  assert.deepEqual(couponCode("AB7K"), { ok: false, error: "format" });
  assert.deepEqual(couponCode("REG_AB7K9M3R"), { ok: false, error: "format" });
  assert.deepEqual(couponCode("REGULAR-AB7K-9M3R"), { ok: false, error: "format" });
  assert.equal(sameCoupon("reg-ab7k-9m3r", "REG AB7K9M3R"), true);
  assert.equal(sameCoupon("REG-AB7K-9M3R", "REG-AB7K-9M3X"), false);
});

test("the confirmation's end time is 48 hours from now, shown in the academy's time zone", () => {
  const now = Date.parse("2026-12-15T08:00:00.000Z");
  assert.equal(extensionEndsAt(now), "2026-12-17T08:00:00.000Z");
  assert.equal(accessTime("2026-12-17T08:00:00.000Z", "short", "en-US"), "Dec 17 · 10:00 AM");
  assert.equal(accessTime("2026-12-14T18:00:00.000Z", "long", "en-US"), "December 14 · 8:00 PM");
});

test("copy names the academy and year, and prerequisites name the work and its lesson", () => {
  assert.equal(extensionTerms("Newton Academy", "2026–27"), "This is your only extension at Newton Academy for 2026–27. It starts now. Assignment deadlines stay the same.");
  assert.match(extensionTerms("Newton Academy", null), /Newton Academy this year\./);
  assert.match(extensionUsedMessage("Newton Academy"), /used your 48-hour extension at Newton Academy this year/);
  assert.deepEqual(prerequisiteLabel(prerequisite(false)), { title: "Measuring g", subtitle: "Lesson" });
  assert.deepEqual(prerequisiteLabel(prerequisite(false, { kind: "exam", title: "Unit 2 exam" })), { title: "Unit 2 exam", subtitle: "Exam · Measuring g" });
});

// ---------------------------------------------------------------------------------------------------------
// Extension

test("the confirmation shows the resulting end time before anything is sent, and Use extension sends once", async () => {
  const h = flowFor(expired());
  h.flow.openExtension();
  assert.equal(h.flow.sheet, "extension");
  assert.equal(h.flow.extensionEndsAt, new Date(START + 48 * 3600_000).toISOString());
  assert.equal(h.calls.length, 0);

  const first = h.flow.submit();
  void h.flow.submit(); // a repeated tap while in flight
  assert.equal(h.flow.phase, "submitting");
  await first;
  assert.equal(h.calls.length, 1);
  assert.equal(h.flow.sheet, null);
  assert.equal(h.flow.granted?.id, h.calls[0]!.key);
  assert.equal(h.granted.length, 1);
});

test("the extension is never offered or sent unless the lesson offers it", async () => {
  for (const input of [expired({ extensionAvailable: false }), active(), locked(), expired({ state: "revoked", access: { status: "revoked", expiresAt: null } })]) {
    const h = flowFor(input);
    h.flow.openExtension();
    await h.flow.submit();
    assert.equal(h.flow.sheet, null);
    assert.equal(h.calls.length, 0);
  }
});

test("a lost extension response keeps the key: Try again and reopening replay the same action", async () => {
  const h = flowFor(expired(), [fail({ error: "outcome_unknown" }), fail({ error: "outcome_unknown" }), "grant"]);
  h.flow.openExtension();
  await h.flow.submit();
  assert.equal(h.flow.phase, "unconfirmed");
  assert.equal(h.flow.error, ACCESS_MESSAGES.unconfirmedExtension);
  assert.deepEqual(h.rereads, ["verify"]);
  await h.flow.submit();
  h.flow.closeSheet();
  assert.equal(h.flow.hasPending, true);
  h.flow.openExtension();
  await h.flow.submit();
  assert.equal(h.calls.length, 3);
  assert.equal(new Set(h.calls.map((c) => c.key)).size, 1);
  assert.equal(h.flow.granted?.id, h.calls[0]!.key);
});

test("a reread showing the unconfirmed extension applied drops the key and closes the confirmation", async () => {
  const h = flowFor(expired(), [fail({ error: "outcome_unknown" })]);
  h.flow.openExtension();
  await h.flow.submit();
  h.flow.update(active());
  assert.equal(h.flow.sheet, null);
  assert.equal(h.flow.phase, "idle");
  assert.equal(h.flow.hasPending, false);
  assert.deepEqual(h.flow.offer, { kind: "none" });
});

test("a reread still showing the lesson expired keeps the unconfirmed key", async () => {
  const h = flowFor(expired(), [fail({ error: "outcome_unknown" })]);
  h.flow.openExtension();
  await h.flow.submit();
  h.flow.update(expired());
  assert.equal(h.flow.phase, "unconfirmed");
  assert.equal(h.flow.hasPending, true);
});

test("a refusal is definitive: the next confirmation uses a new key and the page rereads", async () => {
  const h = flowFor(expired(), [fail({ error: "extension_used" }), "grant"]);
  h.flow.openExtension();
  await h.flow.submit();
  assert.equal(h.flow.phase, "refused");
  assert.equal(h.flow.error, extensionUsedMessage("Newton Academy"));
  assert.deepEqual(h.rereads, ["changed"]);
  assert.equal(h.flow.hasPending, false);
  // The reread says it's spent: the confirmation closes and the used state shows.
  h.flow.update(expired({ extensionAvailable: false }));
  assert.equal(h.flow.sheet, null);
  assert.equal(h.flow.offer.kind, "extension_used");
});

test("a lost academy or lesson closes the sheet and asks the page to reread", async () => {
  const h = flowFor(expired(), [fail({ error: "learning_unavailable", reason: "suspended" })]);
  h.flow.openExtension();
  await h.flow.submit();
  assert.equal(h.flow.sheet, null);
  assert.deepEqual(h.rereads, ["unavailable"]);
});

// ---------------------------------------------------------------------------------------------------------
// Coupons

test("an empty or malformed code is caught on the field without a request", async () => {
  const h = flowFor(locked());
  h.flow.openCoupon();
  await h.flow.submit();
  assert.equal(h.flow.fieldError, ACCESS_MESSAGES.couponEmpty);
  h.flow.setCouponDraft("AB7");
  await h.flow.submit();
  assert.equal(h.flow.fieldError, ACCESS_MESSAGES.couponFormat);
  assert.equal(h.calls.length, 0);
});

test("redeeming sends the normalized code once and reports the grant", async () => {
  const h = flowFor(locked());
  h.flow.openCoupon();
  h.flow.setCouponDraft(" reg-ab7k-9m3r ");
  await h.flow.submit();
  assert.deepEqual(h.calls.map((c) => c.code), ["REG-AB7K-9M3R"]);
  assert.equal(h.flow.sheet, null);
  assert.equal(h.flow.couponDraft, "");
  assert.equal(h.granted.length, 1);
});

test("an unconfirmed redemption locks its code and replays it with the same key", async () => {
  const h = flowFor(locked(), [fail({ error: "outcome_unknown" }), "grant"]);
  h.flow.openCoupon();
  h.flow.setCouponDraft("REG-AB7K-9M3R");
  await h.flow.submit();
  assert.equal(h.flow.phase, "unconfirmed");
  h.flow.setCouponDraft("REG-XXXX-XXXX");
  assert.equal(h.flow.couponDraft, "REG-AB7K-9M3R");
  await h.flow.submit();
  assert.deepEqual(h.calls.map((c) => [c.key, c.code]), [
    [h.calls[0]!.key, "REG-AB7K-9M3R"],
    [h.calls[0]!.key, "REG-AB7K-9M3R"],
  ]);
});

test("a refused code shows on the field; a corrected code is a new action with a new key", async () => {
  const h = flowFor(locked(), [fail({ error: "coupon_unavailable", format: false }), "grant"]);
  h.flow.openCoupon();
  h.flow.setCouponDraft("REG-AB7K-9M3R");
  await h.flow.submit();
  assert.equal(h.flow.fieldError, ACCESS_MESSAGES.couponUnavailable);
  assert.equal(h.flow.error, null);
  h.flow.setCouponDraft("REG-AB7K-9M3X");
  assert.equal(h.flow.fieldError, null);
  await h.flow.submit();
  assert.notEqual(h.calls[0]!.key, h.calls[1]!.key);
});

test("a dismissed in-flight-free attempt keeps its key only for the same code", async () => {
  const h = flowFor(locked(), [fail({ error: "cancelled" }), "grant"]);
  h.flow.openCoupon();
  h.flow.setCouponDraft("REG-AB7K-9M3R");
  await h.flow.submit();
  assert.equal(h.flow.phase, "unconfirmed");
  h.flow.closeSheet();
  h.flow.openCoupon();
  await h.flow.submit();
  assert.equal(h.calls[0]!.key, h.calls[1]!.key);
});

test("the sheet can't be dismissed while redeeming", async () => {
  const pending = deferred<AccessResult>();
  const h = flowFor(locked(), [pending.promise]);
  h.flow.openCoupon();
  h.flow.setCouponDraft("REG-AB7K-9M3R");
  const done = h.flow.submit();
  h.flow.closeSheet();
  h.flow.setCouponDraft("other");
  assert.equal(h.flow.sheet, "coupon");
  assert.equal(h.flow.couponDraft, "REG-AB7K-9M3R");
  pending.resolve({ ok: true, grant: grant(h.calls[0]!.key) });
  await done;
  assert.equal(h.flow.sheet, null);
});

test("a throttled attempt waits for Retry-After before another can be sent", async () => {
  const h = flowFor(locked(), [fail({ error: "rate_limited", retryAfter: 600 }), "grant"]);
  h.flow.openCoupon();
  h.flow.setCouponDraft("REG-AB7K-9M3R");
  await h.flow.submit();
  assert.equal(h.flow.error, ACCESS_MESSAGES.rateLimited);
  assert.equal(h.flow.waiting, true);
  await h.flow.submit();
  assert.equal(h.calls.length, 1);
  await h.clock.advance(600_000);
  assert.equal(h.flow.waiting, false);
  await h.flow.submit();
  assert.equal(h.calls.length, 2);
});

test("unmet prerequisites send nothing, and a server refusal for them asks for a reread", async () => {
  const blocked = flowFor(locked({ prerequisitesMet: false, prerequisites: [prerequisite(false)] }));
  blocked.flow.openCoupon();
  await blocked.flow.submit();
  assert.equal(blocked.calls.length, 0);

  const h = flowFor(locked(), [fail({ error: "prerequisites_required" })]);
  h.flow.openCoupon();
  h.flow.setCouponDraft("REG-AB7K-9M3R");
  await h.flow.submit();
  assert.equal(h.flow.error, ACCESS_MESSAGES.prerequisitesRequired);
  assert.deepEqual(h.rereads, ["changed"]);
});

// ---------------------------------------------------------------------------------------------------------
// Ownership

test("a late answer after the account ends or the page closes commits nothing", async () => {
  for (const end of ["scope", "dispose"] as const) {
    const pending = deferred<AccessResult>();
    const h = flowFor(expired(), [pending.promise]);
    h.flow.openExtension();
    const done = h.flow.submit();
    if (end === "scope") h.scope.end();
    else h.flow.dispose();
    pending.resolve({ ok: true, grant: grant(h.calls[0]!.key) });
    await done;
    await flush();
    assert.equal(h.flow.granted, null);
    assert.equal(h.granted.length, 0);
  }
});

test("another lesson resets the flow and supersedes the request in flight", async () => {
  const pending = deferred<AccessResult>();
  const h = flowFor(expired(), [pending.promise]);
  h.flow.openExtension();
  const done = h.flow.submit();
  h.flow.update(expired({ lessonId: OTHER_LESSON }));
  assert.equal(h.flow.sheet, null);
  assert.equal(h.flow.phase, "idle");
  assert.equal(h.flow.hasPending, false);
  pending.resolve({ ok: true, grant: grant(h.calls[0]!.key) });
  await done;
  assert.equal(h.flow.granted, null);
});

test("suspension supersedes an in-flight confirmation even on the same lesson", async () => {
  const pending = deferred<AccessResult>();
  const h = flowFor(expired(), [pending.promise]);
  h.flow.openExtension();
  const done = h.flow.submit();
  h.flow.update(expired({ academyAccess: "suspended" }));
  assert.equal(h.flow.sheet, null);
  assert.equal(h.flow.hasPending, false);
  pending.resolve({ ok: true, grant: grant(h.calls[0]!.key) });
  await done;
  assert.equal(h.flow.granted, null);
  assert.equal(h.granted.length, 0);
});

test("a receipt cannot conceal a later suspension or expired lesson", async () => {
  for (const next of [active({ academyAccess: "suspended" }), expired({ extensionAvailable: false })]) {
    const h = flowFor(expired());
    h.flow.openExtension();
    await h.flow.submit();
    h.flow.update(active());
    assert.ok(h.flow.granted);
    h.flow.update(next);
    assert.equal(h.flow.granted, null);
  }
});

test("signing out before confirmation prevents a submission", async () => {
  const h = flowFor(expired());
  h.flow.openExtension();
  h.scope.end();
  await h.flow.submit();
  assert.equal(h.calls.length, 0);
});

test("coupons remain separate from expired or revoked grants and annual extension eligibility", async () => {
  for (const input of [expired(), expired({ extensionAvailable: false }), expired({ state: "revoked", access: { status: "revoked", expiresAt: null } })]) {
    const h = flowFor(input);
    h.flow.openCoupon();
    h.flow.setCouponDraft("REG-AB7K-9M3R");
    await h.flow.submit();
    assert.deepEqual(h.calls.map((call) => call.action), ["coupon"]);
  }
  for (const input of [active(), expired({ prerequisitesMet: false }), expired({ academyAccess: "suspended" }), expired({ couponType: null })]) {
    assert.equal(flowFor(input).flow.canOpen("coupon"), false);
  }
});

test("an uncertain redemption prevents spending the extension and survives an allowance change", async () => {
  const h = flowFor(expired(), [fail({ error: "outcome_unknown" }), "grant"]);
  h.flow.openCoupon();
  h.flow.setCouponDraft("REG-AB7K-9M3R");
  await h.flow.submit();
  h.flow.closeSheet();
  h.flow.openExtension();
  assert.equal(h.flow.sheet, null);
  h.flow.update(expired({ extensionAvailable: false }));
  h.flow.openCoupon();
  await h.flow.submit();
  assert.equal(h.calls[0]!.key, h.calls[1]!.key);
  assert.equal(h.calls[1]!.action, "coupon");
});

test("the extension estimate follows the clock until submission and stays fixed across retries", async () => {
  const h = flowFor(expired(), [fail({ error: "outcome_unknown" })]);
  h.flow.openExtension();
  await h.clock.advance(60_000);
  const estimate = h.flow.extensionEndsAt;
  assert.equal(estimate, extensionEndsAt(START + 60_000));
  await h.flow.submit();
  h.flow.closeSheet();
  await h.clock.advance(120_000);
  h.flow.openExtension();
  assert.equal(h.flow.extensionEndsAt, estimate);
  assert.equal(h.flow.canOpen("coupon"), false);
});
