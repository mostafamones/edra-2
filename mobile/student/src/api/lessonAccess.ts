import type { AccountScope } from "../core/scope.ts";
import { ApiError, apiPath, type ApiClient, type IdempotencyKey } from "./client.ts";
import { read, UUID } from "./publicClient.ts";

/**
 * Lesson access actions (web/docs/api/student-playback.md#coupons-and-the-annual-extension):
 *
 * - `POST /api/v1/student/academies/{academyId}/lessons/{lessonId}/coupon-redemptions` with `{code}`.
 * - `POST /api/v1/student/academies/{academyId}/lessons/{lessonId}/extension` with no body.
 *
 * Both need an `Idempotency-Key` UUID created once per student action and reused, with the same body, for
 * every retry of it. The server makes that key the grant id and returns the first receipt for a replay, so a
 * lost response or a repeated tap never redeems or extends twice. Identity, the annual record, eligibility
 * and the remaining allowance come from the bearer session on the server; the client sends only ids and
 * the code. Implementations never reject.
 */

/** The issued grant. `id` equals the request's idempotency key; `expiresAt` is authoritative. */
export type AccessGrant = Readonly<{
  id: string;
  issuedAt: string;
  expiresAt: string;
  /** The expiry of the access this grant follows (the expired access for an extension), if any. */
  previousExpiry: string | null;
}>;

/** Why the academy can't learn now (`403 LEARNING_UNAVAILABLE`); `unavailable` is a database refusal. */
export type LearningUnavailableReason = "suspended" | "not_started" | "no_current_year" | "unavailable";

/** `409 EXTENSION_NOT_ELIGIBLE` `details.reason`, or `null` when the server sent none we know. */
export type ExtensionIneligibility = "active" | "never_granted" | "revoked";

/**
 * Definitive refusals: nothing was redeemed or extended and no receipt exists, so the next attempt uses a
 * new key. `outcome_unknown` is the only failure where the action may have applied.
 *
 * - `coupon_unavailable`: unknown, revoked, already used or malformed code (`format` when rejected before
 *   the server's lookup). `coupon_type_mismatch`: another coupon type or academic scope.
 * - `coupon_used`: a coupon was already redeemed for this lesson, even if that access has expired.
 * - `prerequisites_required`: the lesson's current requirements are unmet (the code is not consumed).
 * - `extension_used`: this academy's extension for the year was spent on some lesson.
 * - `extension_not_eligible`: the access is still active, was never granted or was revoked.
 * - `access_required`: `403 LESSON_ACCESS_REQUIRED`, not expected here; reread the lesson.
 * - `learning_unavailable`: the academy can't learn now; clear its protected lesson data.
 * - `not_found`: the academy isn't connected or the lesson isn't visible; return to the list.
 * - `idempotency_conflict`: the key was used for another request; reread the lesson before anything else.
 * - `rate_limited`: `429` (coupon attempt limit or API quota); wait `retryAfter` seconds when given.
 * - `invalid`: `400`, a malformed request (never expected from this client).
 * - `unauthenticated`: 401 after the transport's one refresh; the session signs out.
 * - `student_required`: 403 for staff accounts.
 * - `outcome_unknown`: a timeout, lost or unreadable response or a `5xx`. Retry with the same key and body
 *   before showing an outcome; never infer success or failure.
 * - `cancelled`: the account scope or the caller ended it; show nothing.
 */
export type AccessFailure =
  | Readonly<{ error: "coupon_unavailable"; format: boolean }>
  | Readonly<{ error: "coupon_type_mismatch" | "coupon_used" | "prerequisites_required" | "extension_used" }>
  | Readonly<{ error: "extension_not_eligible"; reason: ExtensionIneligibility | null }>
  | Readonly<{ error: "learning_unavailable"; reason: LearningUnavailableReason | null }>
  | Readonly<{ error: "rate_limited"; retryAfter: number | null }>
  | Readonly<{
      error:
        | "access_required"
        | "not_found"
        | "idempotency_conflict"
        | "invalid"
        | "unauthenticated"
        | "student_required"
        | "outcome_unknown"
        | "cancelled";
    }>;

export type AccessResult = Readonly<{ ok: true; grant: AccessGrant }> | Readonly<{ ok: false; failure: AccessFailure }>;

export type AccessCall = Readonly<{
  scope: AccountScope;
  /** The owning academy (never All academies). */
  academyId: string;
  lessonId: string;
  /** One student action's key; reuse it for every retry of that action. */
  key: IdempotencyKey;
  signal?: AbortSignal;
}>;

export interface LessonAccessService {
  /** A fresh key for one student action (tapping Redeem or Use extension). */
  newKey(): IdempotencyKey;
  /** `code` as the student typed it, already passed through `couponCode`; the server normalizes it. */
  redeemCoupon(call: AccessCall & Readonly<{ code: string }>): Promise<AccessResult>;
  extend(call: AccessCall): Promise<AccessResult>;
}

const LEARNING_REASONS = ["suspended", "not_started", "no_current_year", "unavailable"] as const;
const EXTENSION_REASONS = ["active", "never_granted", "revoked"] as const;

export const lessonPath = (academyId: string, lessonId: string, action: "coupon-redemptions" | "extension") =>
  apiPath("api", "v1", "student", "academies", academyId, "lessons", lessonId, action);

/**
 * The receipt for the request that produced it: the grant id must equal the key we sent (a different grant
 * would belong to another action) and it must end after it starts.
 */
export function decodeReceipt(json: unknown, key: string): AccessGrant {
  const body = read.object(json);
  if (!("grant" in body)) throw new TypeError("grant expected");
  const grant = read.object(body.grant);
  for (const name of ["id", "issued_at", "expires_at", "previous_expiry"]) {
    if (!(name in grant)) throw new TypeError(`${name} expected`);
  }
  const id = read.string(grant.id, UUID);
  if (id.toLowerCase() !== key.toLowerCase()) throw new TypeError("grant for another request");
  const issuedAt = read.time(grant.issued_at);
  const expiresAt = read.time(grant.expires_at);
  if (Date.parse(expiresAt) <= Date.parse(issuedAt)) throw new TypeError("grant ends before it starts");
  return { id, issuedAt, expiresAt, previousExpiry: grant.previous_expiry === null ? null : read.time(grant.previous_expiry) };
}

function reasonOf<T extends string>(details: unknown, options: readonly T[]): T | null {
  if (typeof details !== "object" || details === null || Array.isArray(details)) return null;
  const reason = (details as Record<string, unknown>).reason;
  return typeof reason === "string" && (options as readonly string[]).includes(reason) ? (reason as T) : null;
}

/** Maps a transport error by kind, status and stable code, never by message. */
export function accessFailureOf(error: unknown): AccessFailure {
  // Anything thrown outside the transport happened before or around a send we can't see: keep the key.
  if (!(error instanceof ApiError)) return { error: "outcome_unknown" };
  const failure = error.failure;
  const code = failure?.code;
  switch (error.kind) {
    case "cancelled":
      return { error: "cancelled" };
    case "unauthenticated":
      return { error: "unauthenticated" };
    case "network":
    case "unreadable":
      return { error: "outcome_unknown" };
    case "forbidden":
      if (code === "STUDENT_ACCOUNT_REQUIRED") return { error: "student_required" };
      if (code === "LESSON_ACCESS_REQUIRED") return { error: "access_required" };
      return { error: "learning_unavailable", reason: reasonOf(failure?.details, LEARNING_REASONS) };
    case "rejected": {
      const status = failure?.status ?? 0;
      if (status >= 500) return { error: "outcome_unknown" };
      if (status === 429 || code === "THROTTLED") return { error: "rate_limited", retryAfter: failure?.retryAfter ?? null };
      if (status === 404) return { error: "not_found" };
      switch (code) {
        case "COUPON_UNAVAILABLE":
          return { error: "coupon_unavailable", format: reasonOf(failure?.details, ["format"] as const) === "format" };
        case "COUPON_TYPE_MISMATCH":
          return { error: "coupon_type_mismatch" };
        case "COUPON_USED":
          return { error: "coupon_used" };
        case "PREREQUISITES_REQUIRED":
          return { error: "prerequisites_required" };
        case "EXTENSION_USED":
          return { error: "extension_used" };
        case "EXTENSION_NOT_ELIGIBLE":
          return { error: "extension_not_eligible", reason: reasonOf(failure?.details, EXTENSION_REASONS) };
        case "IDEMPOTENCY_CONFLICT":
          return { error: "idempotency_conflict" };
        default:
          // An unknown 4xx is still a definitive answer; reread the lesson rather than guess.
          return { error: "invalid" };
      }
    }
  }
}

export class ApiLessonAccessService implements LessonAccessService {
  private readonly api: Pick<ApiClient, "post" | "newIdempotencyKey">;

  constructor(api: Pick<ApiClient, "post" | "newIdempotencyKey">) {
    this.api = api;
  }

  newKey(): IdempotencyKey {
    return this.api.newIdempotencyKey();
  }

  redeemCoupon(call: AccessCall & Readonly<{ code: string }>): Promise<AccessResult> {
    return this.send(call, "coupon-redemptions", { code: call.code });
  }

  extend(call: AccessCall): Promise<AccessResult> {
    return this.send(call, "extension", undefined);
  }

  private async send(call: AccessCall, action: "coupon-redemptions" | "extension", body: unknown): Promise<AccessResult> {
    // A non-UUID id can't name a visible lesson, and a non-UUID key would be refused before anything runs.
    if (!UUID.test(call.academyId) || !UUID.test(call.lessonId)) return { ok: false, failure: { error: "not_found" } };
    if (!UUID.test(call.key)) return { ok: false, failure: { error: "invalid" } };
    try {
      const grant = await this.api.post(lessonPath(call.academyId, call.lessonId, action), body, call.key, {
        scope: call.scope,
        signal: call.signal,
        decode: (json) => decodeReceipt(json, call.key),
      });
      return { ok: true, grant };
    } catch (error) {
      return { ok: false, failure: accessFailureOf(error) };
    }
  }
}
