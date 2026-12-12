export type VerificationResult<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * An inbound-first signup challenge. `claim` is the browser-held secret that alone reads its status and
 * completes the registration; keep it in memory and out of URLs and storage.
 */
export type SignupChallenge = { id: string; claim: string; phone: string; link: string; expiresAt: string; retryAt: string };
export type SignupStatus = "pending" | "verified" | "expired" | "locked" | "superseded" | "completed" | "not_found";
/** `use_code`: inbound signup is not enabled; the caller uses the outbound code signup instead. */
export type SignupStartError = "use_code" | "invalid_request" | "cooldown" | "rate_limited" | "unavailable";
/** The account exists with the claim holder's password and a confirmed phone; the browser signs in with it. */
export type SignupCompletion = { phone: string };

/** A parent link for the signed-in student. `link` opens WhatsApp with the challenge prefilled. */
export type ParentChallenge = { id: string; phone: string; link: string; expiresAt: string; retryAt: string };
export type ParentStatus =
  | { status: "none" }
  | { status: "pending" | "verified" | "expired" | "locked" | "superseded"; id: string; phone: string; expiresAt: string; retryAt: string };
