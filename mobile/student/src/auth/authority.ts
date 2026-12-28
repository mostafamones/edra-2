/**
 * The single auth authority's contract. Exactly one implementation exists per app process (the Supabase
 * adapter in `supabaseAuthority.ts`); everything else obtains identity and tokens through it. Adapters
 * classify their SDK's errors by type and auth-server response, never by message text.
 */

/**
 * Why a stored session couldn't be used. Only `signedOut` means the credentials are gone or definitively
 * rejected; everything else keeps them.
 * - `unavailable`: network failure, timeout, 429, 5xx or an unclassified failure.
 * - `cancelled`: the work was cancelled, or its refresh was discarded because the stored session changed.
 */
export type AuthFailureKind = "signedOut" | "unavailable" | "cancelled";

export class AuthFailure extends Error {
  readonly kind: AuthFailureKind;

  constructor(kind: AuthFailureKind) {
    super(`Auth failure: ${kind}`);
    this.name = "AuthFailure";
    this.kind = kind;
  }
}

/**
 * Why a password sign-in failed. Nothing is stored for any of them.
 * - `invalidCredentials`: the auth server rejected the phone and password pair.
 * - `phoneNotConfirmed`: the account exists but its number was never verified (an unfinished signup);
 *   verifying the number through account creation finishes it.
 * - `studentAccountRequired`: the account is a staff account and cannot use Edra Student.
 * - `sessionNotAllowed`: the auth server issued a session, but Edra's API refused it (`401`); nothing is
 *   kept on the device.
 * - `rateLimited`: too many attempts (429 or a rate-limit code).
 * - `network`: the auth server or Edra API couldn't be reached.
 * - `other`: any other refusal (including a session that isn't ordinary student access) or an
 *   unclassified failure.
 */
export type SignInFailureKind =
  | "invalidCredentials"
  | "phoneNotConfirmed"
  | "studentAccountRequired"
  | "sessionNotAllowed"
  | "rateLimited"
  | "network"
  | "other";

export class SignInFailure extends Error {
  readonly kind: SignInFailureKind;

  constructor(kind: SignInFailureKind) {
    super(`Sign-in failure: ${kind}`);
    this.name = "SignInFailure";
    this.kind = kind;
  }
}

/** The authenticated Supabase user. Carries no token; obtain one per request via `accessToken`. */
export type SessionIdentity = Readonly<{ userId: string }>;

export interface AuthAuthority {
  /** Resolves once a valid (refreshed if needed) stored session exists. Rejects with `AuthFailure`. */
  restoreSession(): Promise<SessionIdentity>;
  /**
   * Password sign-in with a normalized `+20` phone. Stores the new session and resolves with its identity,
   * or rejects with `SignInFailure`. Runs in the same mutation queue as `signOut`, so it never interleaves
   * with clearing an earlier session. Only an ordinary password session is accepted: a phone-code or
   * recovery session is never stored as a signed-in student.
   */
  signIn(phone: string, password: string): Promise<SessionIdentity>;
  /** The current access token; `forceRefresh` renews it first (used once after a 401). Rejects with `AuthFailure`. */
  accessToken(forceRefresh: boolean): Promise<string>;
  /**
   * Clears this device's stored session, even if revoking it on the server fails. Never rejects. Session
   * writes are serialized with it, so it never deletes a session stored by a later call (a later sign-in,
   * including the same user's). Only a device storage failure can leave the session in place.
   */
  signOut(): Promise<void>;
  /**
   * Identity changes the authority observed on its own (a background refresh was rejected, the stored
   * session was replaced). `null` means signed out. Delivered asynchronously, outside the SDK's lock, and
   * coalesced to the newest identity. Returns an unsubscribe function.
   */
  onIdentityChange(listener: (identity: SessionIdentity | null) => void): () => void;
}
