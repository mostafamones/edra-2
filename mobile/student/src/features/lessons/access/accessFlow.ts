import type { IdempotencyKey } from "../../../api/client.ts";
import type { AccessFailure, AccessGrant, LessonAccessService } from "../../../api/lessonAccess.ts";
import { systemClock, type Clock } from "../../../core/clock.ts";
import { Model } from "../../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../../core/scope.ts";
import { accessOffer, canRedeem, couponCode, extensionEndsAt, sameCoupon, type AccessOffer, type LessonAccessInput } from "./accessModel.ts";
import { ACCESS_MESSAGES, accessFailureMessage } from "./messages.ts";

export type AccessAction = "coupon" | "extension";

/**
 * - `idle`: nothing in flight.
 * - `submitting`: one request in flight; further taps and edits are ignored and the sheet can't be dismissed.
 * - `unconfirmed`: the last request may have applied (timeout, lost or unreadable answer, `5xx`). Its key and
 *   body are kept, so Try again replays the same action; the page rereads the lesson meanwhile.
 * - `refused`: a definitive refusal; nothing was redeemed or extended. The next attempt uses a new key.
 */
export type AccessPhase = "idle" | "submitting" | "unconfirmed" | "refused";

/**
 * Why the page should read the lesson again.
 * - `verify`: an outcome is unconfirmed; the lesson's `access` and `state` show whether it applied.
 * - `changed`: the server's answer contradicts the lesson on screen (already used, prerequisites, conflict).
 * - `unavailable`: the lesson or academy is no longer readable (404 or `LEARNING_UNAVAILABLE`); the page
 *   handles the reread's own refusal (clear protected data, return to the list).
 */
export type RereadCause = "verify" | "changed" | "unavailable";

export type LessonAccessCallbacks = Readonly<{
  /** A receipt arrived (or a replay returned the first one). Reread the lesson; `grant.expiresAt` is authoritative. */
  onGranted?: (grant: AccessGrant, action: AccessAction) => void;
  onReread?: (cause: RereadCause) => void;
}>;

export type LessonAccessFlowDependencies = Readonly<{
  service: LessonAccessService;
  /** The signed-in account. Nothing commits once it ends. */
  scope: AccountScope;
  input: LessonAccessInput;
  clock?: Clock;
  callbacks?: LessonAccessCallbacks;
}>;

type Pending = Readonly<{ action: "coupon"; key: IdempotencyKey; code: string }> | Readonly<{ action: "extension"; key: IdempotencyKey }>;

const identity = (input: LessonAccessInput) => `${input.academyId}|${input.lessonId}`;

/**
 * Coupon redemption and the annual 48-hour extension for one lesson on one account.
 *
 * Lost-response safety: one key per student action. The key and body stay with the pending action until a
 * definitive answer (a receipt or a refusal), across retries, sheet dismissal and reopening, so a repeated
 * tap, a timeout or a `5xx` replays the same request and the server returns the first receipt instead of
 * redeeming or extending again. A changed code is a new action with a new key. An unconfirmed coupon locks
 * its code until it is confirmed. Restarting the app drops the key; the reread lesson then shows whether
 * the action applied and no longer offers it if it did.
 *
 * Offers come only from the server's lesson answer (`update` after each reread). A receipt never makes the
 * page treat the lesson as active by itself: `onGranted` asks the page to reread.
 */
export class LessonAccessFlow extends Model {
  input: LessonAccessInput;
  offer: AccessOffer;
  sheet: AccessAction | null = null;
  phase: AccessPhase = "idle";
  couponDraft = "";
  /** Validation or a coupon refusal, shown on the code field. */
  fieldError: string | null = null;
  /** A refusal or unconfirmed outcome, shown in the open sheet. */
  error: string | null = null;
  /** The end time shown before confirmation: 48 hours from now, frozen during a pending action. */
  extensionEndsAt: string | null = null;
  /** The last receipt for this lesson. */
  granted: AccessGrant | null = null;
  /** Submissions wait until this time after `429`. */
  retryAt: number | null = null;

  private readonly deps: LessonAccessFlowDependencies;
  private readonly clock: Clock;
  private readonly request = new LatestRequest();
  private callbacks: LessonAccessCallbacks;
  private pending: Pending | null = null;
  private estimateTimer: unknown = null;
  private retryTimer: unknown = null;
  private disposed = false;

  constructor(deps: LessonAccessFlowDependencies) {
    super();
    this.deps = deps;
    this.clock = deps.clock ?? systemClock;
    this.callbacks = deps.callbacks ?? {};
    this.input = deps.input;
    this.offer = accessOffer(deps.input);
  }

  /** Whether an action's key is kept for a replay (an unconfirmed or dismissed attempt). */
  get hasPending(): boolean {
    return this.pending !== null;
  }

  get waiting(): boolean {
    return this.retryAt !== null && this.clock.now() < this.retryAt;
  }

  setCallbacks(callbacks: LessonAccessCallbacks): void {
    this.callbacks = callbacks;
  }

  /**
   * The page's latest lesson answer. Another lesson or academy resets the flow (and supersedes anything in
   * flight). For the same lesson, an offer that no longer matches the open sheet closes it; once the lesson
   * no longer offers the pending action (it applied, or access changed), its key is dropped.
   */
  update(input: LessonAccessInput): void {
    if (this.disposed) return;
    const offer = accessOffer(input);
    const changedLesson = identity(input) !== identity(this.input);
    const action = this.pending?.action ?? this.sheet;
    const couponChanged = !canRedeem(input) || input.couponType !== this.input.couponType;
    const invalidated = action === "extension" ? offer.kind !== "extension" : couponChanged;
    if (changedLesson || invalidated) {
      this.request.cancel();
      this.pending = null;
      this.couponDraft = "";
      this.stopEstimate();
      this.extensionEndsAt = null;
      this.resetStatus();
      this.sheet = null;
    }
    // A receipt can accompany the matching active lesson, never a later refusal or another grant.
    if (changedLesson || input.academyAccess !== "active" || input.access.status !== "active" ||
        input.access.expiresAt !== this.granted?.expiresAt) this.granted = null;
    this.input = input;
    this.offer = offer;
    this.changed();
  }

  canOpen(action: AccessAction): boolean {
    if (this.disposed || !this.deps.scope.isActive || this.granted || (this.pending && this.pending.action !== action)) return false;
    return action === "coupon" ? canRedeem(this.input) : this.offer.kind === "extension";
  }

  openCoupon(): void {
    if (!this.canOpen("coupon") || this.sheet) return;
    this.sheet = "coupon";
    this.changed();
  }

  openExtension(): void {
    if (!this.canOpen("extension") || this.sheet) return;
    this.sheet = "extension";
    if (!this.pending) this.startEstimate();
    this.changed();
  }

  /** Dismissal keeps a pending key and the typed code, so reopening and confirming replays the same action. */
  closeSheet(): void {
    if (!this.sheet || this.phase === "submitting") return;
    this.stopEstimate();
    this.sheet = null;
    if (this.phase === "refused") this.resetStatus();
    this.error = this.phase === "unconfirmed" ? this.error : null;
    this.changed();
  }

  setCouponDraft(text: string): void {
    if (this.disposed || this.phase === "submitting" || this.phase === "unconfirmed") return;
    this.couponDraft = text;
    this.fieldError = null;
    if (this.phase === "refused") this.resetStatus();
    if (this.pending?.action === "coupon" && !sameCoupon(this.pending.code, text)) this.pending = null;
    this.changed();
  }

  /** Redeem the typed code, or confirm the extension, depending on the open sheet. */
  async submit(): Promise<void> {
    if (this.disposed || !this.deps.scope.isActive || !this.sheet || this.phase === "submitting" || this.waiting) return;
    const action = this.sheet;
    let pending: Pending;
    if (action === "coupon") {
      if (!this.canOpen("coupon")) return;
      const parsed = this.pending?.action === "coupon" ? { ok: true as const, code: this.pending.code } : couponCode(this.couponDraft);
      if (!parsed.ok) {
        this.fieldError = parsed.error === "empty" ? ACCESS_MESSAGES.couponEmpty : ACCESS_MESSAGES.couponFormat;
        this.changed();
        return;
      }
      pending = this.pending?.action === "coupon" ? this.pending : { action: "coupon", key: this.deps.service.newKey(), code: parsed.code };
    } else {
      if (!this.canOpen("extension")) return;
      pending = this.pending?.action === "extension" ? this.pending : { action: "extension", key: this.deps.service.newKey() };
    }
    this.stopEstimate();
    this.pending = pending;
    this.phase = "submitting";
    this.fieldError = null;
    this.error = null;
    this.changed();

    const ticket = this.request.begin();
    const call = { scope: this.deps.scope, academyId: this.input.academyId, lessonId: this.input.lessonId, key: pending.key, signal: ticket.signal };
    const result = pending.action === "coupon" ? await this.deps.service.redeemCoupon({ ...call, code: pending.code }) : await this.deps.service.extend(call);
    if (!ticket.isCurrent() || this.disposed || !this.deps.scope.isActive) return;

    if (result.ok) {
      this.pending = null;
      this.phase = "idle";
      this.granted = result.grant;
      this.sheet = null;
      this.couponDraft = "";
      this.changed();
      this.callbacks.onGranted?.(result.grant, action);
      return;
    }
    this.fail(result.failure, action);
  }

  dispose(): void {
    this.disposed = true;
    this.stopEstimate();
    this.request.cancel();
    if (this.retryTimer !== null) this.clock.clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private fail(failure: AccessFailure, action: AccessAction): void {
    if (failure.error === "cancelled") {
      // The account or page ended the request; keep the key in case it reached the server.
      this.phase = this.pending ? "unconfirmed" : "idle";
      this.error = this.pending ? (action === "coupon" ? ACCESS_MESSAGES.unconfirmedCoupon : ACCESS_MESSAGES.unconfirmedExtension) : null;
      this.changed();
      return;
    }
    if (failure.error === "outcome_unknown") {
      this.phase = "unconfirmed";
      this.error = action === "coupon" ? ACCESS_MESSAGES.unconfirmedCoupon : ACCESS_MESSAGES.unconfirmedExtension;
      this.changed();
      this.callbacks.onReread?.("verify");
      return;
    }
    // Definitive: nothing was applied and no receipt exists for this key.
    this.pending = null;
    this.phase = "refused";
    const message = accessFailureMessage(failure, this.input.academyName);
    const onField = action === "coupon" && (failure.error === "coupon_unavailable" || failure.error === "coupon_type_mismatch");
    this.fieldError = onField ? message : null;
    this.error = onField ? null : message;
    if (failure.error === "rate_limited") this.wait(failure.retryAfter);
    let reread: RereadCause | null = null;
    switch (failure.error) {
      case "not_found":
      case "learning_unavailable":
        reread = "unavailable";
        this.sheet = null;
        break;
      case "coupon_used":
      case "prerequisites_required":
      case "extension_used":
      case "extension_not_eligible":
      case "access_required":
      case "idempotency_conflict":
        reread = "changed";
        break;
    }
    if (this.sheet === "extension") this.startEstimate();
    this.changed();
    if (reread) this.callbacks.onReread?.(reread);
  }

  private startEstimate(): void {
    this.stopEstimate();
    const now = this.clock.now();
    this.extensionEndsAt = extensionEndsAt(now);
    this.estimateTimer = this.clock.setTimeout(() => {
      if (this.disposed || !this.deps.scope.isActive || this.sheet !== "extension" || this.pending) return;
      this.startEstimate();
      this.changed();
    }, 60_000 - (now % 60_000));
  }

  private stopEstimate(): void {
    if (this.estimateTimer !== null) this.clock.clearTimeout(this.estimateTimer);
    this.estimateTimer = null;
  }

  private wait(retryAfter: number | null): void {
    if (this.retryTimer !== null) this.clock.clearTimeout(this.retryTimer);
    const ms = Math.max(1, retryAfter ?? 30) * 1000;
    this.retryAt = this.clock.now() + ms;
    this.retryTimer = this.clock.setTimeout(() => {
      this.retryTimer = null;
      this.retryAt = null;
      if (!this.disposed) this.changed();
    }, ms);
  }

  private resetStatus(): void {
    this.phase = "idle";
    this.fieldError = null;
    this.error = null;
  }
}
