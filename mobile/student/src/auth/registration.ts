/**
 * The trusted account-creation and password-recovery boundary. The web service owns these operations
 * (`web/src/modules/verification`, `web/src/modules/auth`); the app binds an implementation once the
 * native transport exists and never decides an outcome itself. Until then `AppServices.registration` is
 * `null` and the app offers neither flow.
 *
 * Implementations resolve every call with a `ServiceResult` and never reject. They keep secrets (the
 * signup claim, passwords, codes, recovery grants) out of logs, URLs, navigation state and storage.
 */

export type ServiceResult<T, E extends string> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; error: E }>;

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
 * Web `SignupStartError`, plus `network` (no response was read). `use_code`: inbound signup is not enabled
 * for this deployment and the caller uses the outbound code signup instead.
 */
export type SignupStartError = "use_code" | "invalid_request" | "cooldown" | "rate_limited" | "unavailable" | "network";

export type SignupReadError = "invalid_request" | "unavailable" | "network";

/**
 * Web `completeSignupVerification` refusals. `unavailable`/`network`: the server released the claim (or
 * never received the request), so the same completion can be retried.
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
 * Proof that a recovery code was verified. Opaque: the trusted service keeps the recovery session (the web
 * keeps it in an httpOnly cookie scoped to recovery). It is never an ordinary student session, is never
 * given to the auth authority and is dropped when the flow ends.
 */
export type RecoveryGrant = Readonly<{ handle: string }>;

/**
 * - `session_expired`: the recovery window closed; request a new code.
 * - `same_password` / `weak_password`: the password was refused; the grant stays usable.
 */
export type RecoveryCompleteError = "session_expired" | "weak_password" | "same_password" | "rate_limited" | "unavailable" | "network";

/**
 * The password changed. `otherSessionsSignedOut` is false when the global sign-out after the change failed
 * (web `stage: "signout"`, `passwordUpdated: true`).
 */
export type RecoveryCompletion = Readonly<{ otherSessionsSignedOut: boolean }>;

export interface RegistrationService {
  /** Opens a WhatsApp challenge for a normalized `+20` phone. Consults no existing account. */
  startSignup(input: Readonly<{ phone: string; fullName: string }>): Promise<ServiceResult<SignupChallenge, SignupStartError>>;
  readSignup(input: Readonly<{ id: string; claim: string }>): Promise<ServiceResult<SignupStatus, SignupReadError>>;
  /** Creates the account with this password once the challenge is verified. Signing in stays with the app. */
  completeSignup(input: Readonly<{ id: string; claim: string; password: string }>): Promise<ServiceResult<Readonly<{ phone: string }>, SignupCompleteError>>;

  /** Code fallback (`use_code`): registers the unconfirmed account and sends a six-digit code. */
  startCodeSignup(input: Readonly<{ phone: string; fullName: string; password: string }>): Promise<ServiceResult<null, CodeError>>;
  resendSignupCode(phone: string): Promise<ServiceResult<null, CodeError>>;
  /** Confirms the phone. Any phone-code session is discarded by the service; the app then signs in with the password. */
  verifySignupCode(input: Readonly<{ phone: string; code: string }>): Promise<ServiceResult<null, CodeError>>;

  /** Sends a recovery code. Answers alike for unknown numbers, so it reveals no account. */
  requestRecoveryCode(phone: string): Promise<ServiceResult<null, CodeError>>;
  verifyRecoveryCode(input: Readonly<{ phone: string; code: string }>): Promise<ServiceResult<RecoveryGrant, CodeError>>;
  /** Sets the new password and signs out every session of the account. */
  completeRecovery(grant: RecoveryGrant, password: string): Promise<ServiceResult<RecoveryCompletion, RecoveryCompleteError>>;
  /** Best-effort withdrawal of an unused grant when the flow is cancelled. */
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
