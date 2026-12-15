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

/** The authenticated Supabase user. Carries no token; obtain one per request via `accessToken`. */
export type SessionIdentity = Readonly<{ userId: string }>;

export interface AuthAuthority {
  /** Resolves once a valid (refreshed if needed) stored session exists. Rejects with `AuthFailure`. */
  restoreSession(): Promise<SessionIdentity>;
  /** The current access token; `forceRefresh` renews it first (used once after a 401). Rejects with `AuthFailure`. */
  accessToken(forceRefresh: boolean): Promise<string>;
  /** Always clears local credentials, even if the server call fails. Never rejects. */
  signOut(): Promise<void>;
  /**
   * Identity changes the authority observed on its own (a background refresh was rejected, the stored
   * session was replaced). `null` means signed out. Returns an unsubscribe function.
   */
  onIdentityChange(listener: (identity: SessionIdentity | null) => void): () => void;
}
