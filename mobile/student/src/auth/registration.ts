/**
 * The trusted account-creation and password-recovery boundary. The web API owns these operations
 * (web/docs/api/student-onboarding.md); `productionRegistration.ts` binds them over the public transport
 * and an isolated Supabase client, and the app never decides an outcome itself. Unconfigured builds have no
 * service (`AppServices.registration` is `null`) and offer neither flow.
 *
 * Implementations resolve every call with a `ServiceResult` and never reject. They keep secrets (the
 * signup claim, passwords, codes, recovery tickets) out of logs, URLs, navigation state and storage.
 * `signal` aborts the request when its flow is cancelled; a cancelled call's result is ignored.
 */

export type ServiceResult<T, E extends string> =
  | Readonly<{ ok: true; value: T }>
  /** `retryAfter`: seconds the server asked to wait (throttling), when known. */
  | Readonly<{ ok: false; error: E; retryAfter?: number }>;

export type CallOptions = Readonly<{ signal?: AbortSignal }>;

/**
 * An inbound-first WhatsApp signup challenge (web `SignupChallenge`). `claim` alone reads its status and
 * completes the registration: it lives only in the flow's memory. `link` opens WhatsApp with the challenge
 * prefilled for the person to send from the number being registered; Edra sends nothing. Times are ISO 8601.
 */
export type SignupChallenge = Readonly<{
  id: string;
  claim: string;
  phone: string;
  link: string;
  expiresAt: string;
  retryAt: string;
}>;

/** Web `SignupStatus`. Only `verified` can be completed; the others never create an account. */
export type SignupStatus = "pending" | "verified" | "expired" | "locked" | "superseded" | "completed" | "not_found";

/**
 * `use_code` (`409 SIGNUP_USE_CODE`): inbound signup is off and the caller uses the code signup instead.
 * `cooldown` / `rate_limited`: `429 THROTTLED`, short or long `Retry-After`. `network`: no response was read.
 */
export type SignupStartError = "use_code" | "invalid_request" | "cooldown" | "rate_limited" | "unavailable" | "network";

export type SignupReadError = "invalid_request" | "unavailable" | "network";

/**
 * Completion refusals. `completed` (`SIGNUP_COMPLETED`): an earlier completion with this claim created the
 * account (its response was lost), so sign in with the same password. `expired`/`locked`/`superseded`/
 * `not_found` come from `410 VERIFICATION_ENDED`. `unavailable`/`network`: the server released the claim,
 * or the outcome is unknown; repeating the same completion is safe and answers `completed` if it applied.
 */
export type SignupCompleteError =
  | "already_registered"
  | "conflict"
  | "completed"
  | "superseded"
  | "pending"
  | "expired"
  | "locked"
  | "not_found"
  | "weak_password"
  | "invalid_request"
  | "unavailable"
  | "network";

/** Failures of the outbound six-digit code operations (signup fallback and recovery). */
export type CodeError =
  | "invalid_code"
  | "expired_code"
  | "rate_limited"
  | "delivery_failed"
  | "already_registered"
  | "weak_password"
  | "unavailable"
  | "network";

/**
 * Proof that a recovery code was verified. Opaque: the service keeps the server's single-use recovery
 * ticket in memory under `handle` and never hands it out. It is never an ordinary student session, is never
 * given to the auth authority and is dropped when the flow ends. `expiresAt` is the ticket's expiry
 * (ISO 8601) when known.
 */
export type RecoveryGrant = Readonly<{ handle: string; expiresAt?: string }>;

/**
 * - `session_expired`: the ticket expired, was used or is unknown; request a new code.
 * - `weak_password`: the password was refused (too weak or the same as before); the grant stays usable.
 * - `outcome_unknown`: the request was sent but no answer was read; the password may have changed.
 *   Repeating with the same grant and the same password is safe: it answers `session_expired` if the change
 *   applied.
 * - `password_maybe_changed`: the server failed (`503`, `500` or another 5xx other than
 *   `SIGN_OUT_INCOMPLETE` with `password_changed`); the password may have changed and the grant is used.
 * - `rate_limited`: `429 THROTTLED`; the grant stays usable after `retryAfter` seconds.
 */
export type RecoveryCompleteError =
  | "session_expired"
  | "weak_password"
  | "outcome_unknown"
  | "password_maybe_changed"
  | "rate_limited"
  | "unavailable"
  | "network";

/**
 * The password changed. `otherSessionsSignedOut` is false for `502 SIGN_OUT_INCOMPLETE`
 * (`details.password_changed: true`): other sessions may remain signed in.
 */
export type RecoveryCompletion = Readonly<{ otherSessionsSignedOut: boolean }>;

export interface RegistrationService {
  /**
   * Opens a WhatsApp challenge for a normalized `+20` phone and trimmed names. Consults no existing
   * account; completing it takes over an unconfirmed account that never signed in.
   */
  startSignup(input: Readonly<{ phone: string; firstName: string; lastName: string }>, options?: CallOptions): Promise<ServiceResult<SignupChallenge, SignupStartError>>;
  readSignup(input: Readonly<{ id: string; claim: string }>, options?: CallOptions): Promise<ServiceResult<SignupStatus, SignupReadError>>;
  /** Creates the account with this password once the challenge is verified. Signing in stays with the app. */
  completeSignup(input: Readonly<{ id: string; claim: string; password: string }>, options?: CallOptions): Promise<ServiceResult<Readonly<{ phone: string }>, SignupCompleteError>>;

  /** Code fallback (`use_code`): registers the unconfirmed account and sends a six-digit code. */
  startCodeSignup(input: Readonly<{ phone: string; fullName: string; password: string }>, options?: CallOptions): Promise<ServiceResult<null, CodeError>>;
  resendSignupCode(phone: string, options?: CallOptions): Promise<ServiceResult<null, CodeError>>;
  /** Confirms the phone. The phone-code session is discarded by the service; the app then signs in with the password. */
  verifySignupCode(input: Readonly<{ phone: string; code: string }>, options?: CallOptions): Promise<ServiceResult<null, CodeError>>;

  /** Sends a recovery code. Answers alike for unknown numbers, so it reveals no account. */
  requestRecoveryCode(phone: string, options?: CallOptions): Promise<ServiceResult<null, CodeError>>;
  verifyRecoveryCode(input: Readonly<{ phone: string; code: string }>, options?: CallOptions): Promise<ServiceResult<RecoveryGrant, CodeError>>;
  /** Sets the new password and signs out every session of the account. A grant is used at most once. */
  completeRecovery(grant: RecoveryGrant, password: string, options?: CallOptions): Promise<ServiceResult<RecoveryCompletion, RecoveryCompleteError>>;
  /** Forgets an unused grant when the flow is cancelled (the ticket then simply expires on the server). */
  discardRecovery(grant: RecoveryGrant): Promise<void>;
}

/** Web `newPasswordSchema` (8+) and the completion bound (72, bcrypt's input limit). */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;
/** Web `signUpSchema` name bound. */
export const NAME_MAX_LENGTH = 50;
export const CODE_LENGTH = 6;
/** Web resend cooldown for outbound codes. */
export const CODE_RESEND_SECONDS = 60;
/** A WhatsApp message sent before expiry is still accepted for this long while Meta retries delivery. */
export const SIGNUP_DELIVERY_GRACE_MS = 5 * 60 * 1000;

/** Only a `https://wa.me/` click-to-chat link is ever opened from a challenge. */
export function isWhatsAppLink(link: string): boolean {
  return /^https:\/\/wa\.me\/\d{6,15}(\?[^\s#]*)?$/.test(link);
}

/** Parses an ISO time to epoch milliseconds, or `null`. */
export function parseTime(value: string): number | null {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}
