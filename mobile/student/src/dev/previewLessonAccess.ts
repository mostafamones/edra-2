import type { IdempotencyKey } from "../api/client.ts";
import type { AccessCall, AccessGrant, AccessResult, LessonAccessService } from "../api/lessonAccess.ts";
import { sameCoupon, type LessonAccessInput } from "../features/lessons/access/accessModel.ts";
import { PREVIEW_ACCESS, type PreviewAccessScenario } from "./samples.ts";

const ACADEMY_ID = "00000000-0000-4000-8000-000000000301";
const LESSON_ID = "00000000-0000-4000-8000-000000000302";
const REQUIRED_ID = "00000000-0000-4000-8000-000000000303";
const WORK_ID = "00000000-0000-4000-8000-000000000304";
const HOUR = 3600_000;
const ACCESS_DAYS = 7;

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

/** The preview lesson's starting facts for a scenario, as the lesson detail would answer them. */
function initialLesson(scenario: PreviewAccessScenario, now: number): LessonAccessInput {
  const base: LessonAccessInput = {
    academyId: ACADEMY_ID,
    academyName: PREVIEW_ACCESS.academy,
    academyAccess: "active",
    yearLabel: "2026–27",
    lessonId: LESSON_ID,
    title: PREVIEW_ACCESS.lesson,
    state: "expired",
    lockReason: null,
    access: { status: "expired", expiresAt: new Date(now - 20 * HOUR).toISOString() },
    couponType: PREVIEW_ACCESS.couponType,
    extensionAvailable: true,
    prerequisitesMet: true,
    prerequisites: [],
  };
  const lockedBase: LessonAccessInput = { ...base, state: "locked", lockReason: "access", access: { status: "locked", expiresAt: null } };
  const unmet = {
    prerequisitesMet: false,
    prerequisites: [
      { kind: "access" as const, lessonId: REQUIRED_ID, lessonTitle: PREVIEW_ACCESS.required, assessmentId: null, title: PREVIEW_ACCESS.required, satisfied: true },
      { kind: "assignment" as const, lessonId: REQUIRED_ID, lessonTitle: PREVIEW_ACCESS.required, assessmentId: WORK_ID, title: PREVIEW_ACCESS.requiredWork, satisfied: false },
    ],
  };
  switch (scenario) {
    case "accessExtension":
    case "accessExtensionLost":
      return base;
    case "accessExtensionUsed":
      return { ...base, extensionAvailable: false };
    case "accessExtensionPrerequisites":
      return { ...base, ...unmet };
    case "accessCoupon":
    case "accessCouponLost":
    case "accessCouponThrottled":
      return lockedBase;
    case "accessPrerequisites":
      return { ...lockedBase, ...unmet };
    case "accessLocked":
      return { ...lockedBase, couponType: null };
    case "accessRevoked":
      return { ...base, state: "revoked", access: { status: "revoked", expiresAt: null } };
  }
}

/**
 * An in-memory stand-in for the access endpoints over one preview lesson. It keeps the server's rules that
 * matter on screen: receipts per idempotency key (a replay returns the first receipt and spends nothing),
 * one coupon per lesson, one extension per year, and the lesson's state after each grant. The `…Lost`
 * scenarios apply the first request and then lose its response, so the replay shows the stored receipt.
 * Nothing reaches a backend.
 */
export class PreviewLessonAccessService implements LessonAccessService {
  lesson: LessonAccessInput;
  private readonly scenario: PreviewAccessScenario;
  private readonly receipts = new Map<string, Readonly<{ action: "coupon" | "extension"; code: string | null; grant: AccessGrant }>>();
  private lost = false;
  /** The lesson before the lost grant: rereads keep answering it (as if offline) until the replay. */
  private stale: LessonAccessInput | null = null;
  private throttled = false;
  private keys = 0;

  constructor(scenario: PreviewAccessScenario, now = Date.now()) {
    this.scenario = scenario;
    this.lesson = initialLesson(scenario, now);
  }

  newKey(): IdempotencyKey {
    this.keys += 1;
    return `00000000-0000-4000-8000-${String(400000000000 + this.keys)}` as IdempotencyKey;
  }

  async redeemCoupon(call: AccessCall & Readonly<{ code: string }>): Promise<AccessResult> {
    await wait(700, call.signal);
    if (call.signal?.aborted) return { ok: false, failure: { error: "cancelled" } };
    const replay = this.receipts.get(call.key);
    this.stale = null;
    if (replay) return replay.action === "coupon" && replay.code !== null && sameCoupon(replay.code, call.code) ? { ok: true, grant: replay.grant } : { ok: false, failure: { error: "idempotency_conflict" } };
    if (this.scenario === "accessCouponThrottled" && !this.throttled) {
      this.throttled = true;
      return { ok: false, failure: { error: "rate_limited", retryAfter: 10 } };
    }
    if (Array.from(this.receipts.values()).some((receipt) => receipt.action === "coupon")) return { ok: false, failure: { error: "coupon_used" } };
    if (!this.lesson.prerequisitesMet) return { ok: false, failure: { error: "prerequisites_required" } };
    if (!sameCoupon(call.code, PREVIEW_ACCESS.code)) return { ok: false, failure: { error: "coupon_unavailable", format: false } };
    const grant = this.issue(call.key, ACCESS_DAYS * 24 * HOUR, null);
    this.receipts.set(call.key, { action: "coupon", code: call.code, grant });
    return this.answer(grant, this.scenario === "accessCouponLost");
  }

  async extend(call: AccessCall): Promise<AccessResult> {
    await wait(700, call.signal);
    if (call.signal?.aborted) return { ok: false, failure: { error: "cancelled" } };
    const replay = this.receipts.get(call.key);
    this.stale = null;
    if (replay) return replay.action === "extension" ? { ok: true, grant: replay.grant } : { ok: false, failure: { error: "idempotency_conflict" } };
    if (this.lesson.state === "revoked") return { ok: false, failure: { error: "extension_not_eligible", reason: "revoked" } };
    if (this.lesson.state !== "expired") return { ok: false, failure: { error: "extension_not_eligible", reason: this.lesson.access.status === "active" ? "active" : "never_granted" } };
    if (!this.lesson.extensionAvailable) return { ok: false, failure: { error: "extension_used" } };
    if (!this.lesson.prerequisitesMet) return { ok: false, failure: { error: "prerequisites_required" } };
    const grant = this.issue(call.key, 48 * HOUR, this.lesson.access.expiresAt);
    this.receipts.set(call.key, { action: "extension", code: null, grant });
    this.lesson = { ...this.lesson, extensionAvailable: false };
    return this.answer(grant, this.scenario === "accessExtensionLost");
  }

  /** The reread: the lesson as it stands now. */
  read(): LessonAccessInput {
    return this.stale ?? this.lesson;
  }

  private issue(key: string, ms: number, previousExpiry: string | null): AccessGrant {
    const now = Date.now();
    this.stale = this.lesson;
    const grant = { id: key, issuedAt: new Date(now).toISOString(), expiresAt: new Date(now + ms).toISOString(), previousExpiry };
    this.lesson = { ...this.lesson, state: "start", lockReason: null, access: { status: "active", expiresAt: grant.expiresAt } };
    return grant;
  }

  /** Applies the grant, then loses the first response in the `…Lost` scenarios. */
  private answer(grant: AccessGrant, loseOnce: boolean): AccessResult {
    if (loseOnce && !this.lost) {
      this.lost = true;
      return { ok: false, failure: { error: "outcome_unknown" } };
    }
    this.stale = null;
    return { ok: true, grant };
  }
}
