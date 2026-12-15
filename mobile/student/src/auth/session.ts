import { Model } from "../core/model.ts";
import { AccountScope } from "../core/scope.ts";
import { AuthFailure, type AuthAuthority, type AuthFailureKind, type SessionIdentity } from "./authority.ts";

/**
 * - `unconfigured`: no public configuration; the bootstrap runs without auth or API.
 * - `restoring`: cold launch is checking the stored session.
 * - `restoreFailed`: the session couldn't be checked right now; credentials are kept and nothing
 *   account-scoped loads until `retryRestore()` succeeds.
 * - `signedOut`: no usable session.
 * - `authenticated`: `scope` owns all account work until it ends.
 */
export type SessionState = "unconfigured" | "restoring" | "restoreFailed" | "signedOut" | "authenticated";

/** Account-scoped cleanup (caches, pending inputs). Runs after the scope ends; failures are ignored. */
export type AccountCleanup = (scope: AccountScope) => void | Promise<void>;

/**
 * Session lifetime over the app's single auth authority. Every attempt bumps a generation so a late result
 * can't override something newer; the account scope ends before any state is cleared.
 */
export class SessionController extends Model {
  state: SessionState;
  scope: AccountScope | null = null;

  private readonly authority: AuthAuthority | null;
  private readonly cleanups = new Set<AccountCleanup>();
  private generation = 0;
  private restoring: Promise<void> | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor(authority: AuthAuthority | null) {
    super();
    this.authority = authority;
    this.state = authority ? "restoring" : "unconfigured";
    this.unsubscribe = authority?.onIdentityChange((identity) => this.observed(identity)) ?? null;
  }

  get userId(): string | null {
    return this.scope?.userId ?? null;
  }

  /** Registers account-scoped cleanup for sign-out and account change. Returns an unregister function. */
  onAccountEnd(cleanup: AccountCleanup): () => void {
    this.cleanups.add(cleanup);
    return () => void this.cleanups.delete(cleanup);
  }

  /** Cold-launch restoration. Concurrent calls share one attempt. */
  restore(): Promise<void> {
    if (!this.authority || this.state !== "restoring") return Promise.resolve();
    this.restoring ??= this.runRestore(this.authority).finally(() => {
      this.restoring = null;
    });
    return this.restoring;
  }

  async retryRestore(): Promise<void> {
    if (this.state !== "restoreFailed") return;
    this.state = "restoring";
    this.changed();
    await this.restore();
  }

  /** Signs out only while `scope` is still current, so a late 401 from an earlier account is ignored. */
  async signOutFrom(scope: AccountScope): Promise<void> {
    if (!scope.isActive || scope !== this.scope) return;
    await this.signOut();
  }

  /** User or definitive sign-out: ends the scope first so nothing in flight can touch the next account. */
  async signOut(): Promise<void> {
    if (!this.authority) return;
    this.generation += 1;
    const ended = this.endScope();
    this.state = "signedOut";
    this.changed();
    await this.authority.signOut();
    await this.runCleanups(ended);
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.endScope();
  }

  private async runRestore(authority: AuthAuthority): Promise<void> {
    const generation = ++this.generation;
    let identity: SessionIdentity | null = null;
    let failure: AuthFailureKind | null = null;
    try {
      identity = await authority.restoreSession();
    } catch (error) {
      failure = error instanceof AuthFailure ? error.kind : "unavailable";
    }
    if (generation !== this.generation || this.state !== "restoring") return;

    if (identity) return this.authenticate(identity);
    if (failure === "signedOut") {
      // Also clears a rejected session the SDK kept, so the next launch doesn't retry it.
      await authority.signOut();
      if (generation !== this.generation || this.state !== "restoring") return;
      this.state = "signedOut";
    } else {
      // Unavailable or a discarded refresh: offer Retry, never an endless spinner.
      this.state = "restoreFailed";
    }
    this.changed();
  }

  private observed(identity: SessionIdentity | null): void {
    if (this.state === "unconfigured" || this.state === "restoring") return;
    if (identity === null) {
      if (this.state !== "authenticated") return;
      this.generation += 1;
      const ended = this.endScope();
      this.state = "signedOut";
      this.changed();
      void this.runCleanups(ended);
      return;
    }
    if (identity.userId === this.scope?.userId) return;
    // A different account now owns the stored session: end the previous account's work first.
    this.generation += 1;
    const ended = this.endScope();
    void this.runCleanups(ended);
    this.authenticate(identity);
  }

  private authenticate(identity: SessionIdentity): void {
    this.endScope();
    this.scope = new AccountScope(identity.userId);
    this.state = "authenticated";
    this.changed();
  }

  private endScope(): AccountScope | null {
    const scope = this.scope;
    scope?.end();
    this.scope = null;
    return scope;
  }

  private async runCleanups(scope: AccountScope | null): Promise<void> {
    if (!scope) return;
    for (const cleanup of [...this.cleanups]) {
      try {
        await cleanup(scope);
      } catch {}
    }
  }
}
