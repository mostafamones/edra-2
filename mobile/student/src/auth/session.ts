import { Model } from "../core/model.ts";
import { AccountScope } from "../core/scope.ts";
import {
  AuthFailure,
  SignInFailure,
  type AuthAuthority,
  type AuthFailureKind,
  type SessionIdentity,
  type SignInFailureKind,
} from "./authority.ts";

/**
 * - `unconfigured`: no public configuration; the bootstrap runs without auth or API.
 * - `restoring`: cold launch is checking the stored session.
 * - `restoreFailed`: the session couldn't be checked right now; credentials are kept and nothing
 *   account-scoped loads until `retryRestore()` succeeds.
 * - `ending`: the previous account's scope has ended and its credentials and account data are being
 *   cleared. No account is exposed until the next state.
 * - `signedOut`: no usable session.
 * - `authenticated`: `scope` owns all account work until it ends.
 */
export type SessionState = "unconfigured" | "restoring" | "restoreFailed" | "ending" | "signedOut" | "authenticated";

/**
 * Account-scoped cleanup (caches, pending inputs). Runs after the scope ends and before the next account or
 * the signed-out state is exposed; cleanups run one at a time and failures are ignored. A cleanup must
 * settle. It requests a sign-out through `requests`, which never waits: the controller's own `signOut()`
 * resolves only after this cleanup finishes, so awaiting it from inside a cleanup never settles.
 */
export type AccountCleanup = (scope: AccountScope, requests: CleanupRequests) => void | Promise<void>;
export type BeforeSignOutHook = (scope: AccountScope) => void | Promise<void>;

export type CleanupRequests = Readonly<{ signOut: () => void }>;

/**
 * A sign-in's outcome. `cancelled`: something newer (a sign-out or teardown) superseded it before its account
 * was exposed; show nothing. `unavailable`: sign-in isn't possible in the current state.
 */
export type SignInResult =
  | Readonly<{ ok: true }>
  | Readonly<{ ok: false; failure: SignInFailureKind | "cancelled" | "unavailable" }>;

type Target = { kind: "signedOut"; clearCredentials: boolean } | { kind: "account"; identity: SessionIdentity };

/**
 * Session lifetime over the app's single auth authority. Account changes are serialized transitions: each
 * one ends the current scope immediately (in-flight work can't commit), then, after every earlier
 * transition, clears credentials when signing out and runs account cleanups, and only then exposes its
 * result. Every transition bumps a generation, so a superseded transition or a late restore result can't
 * override something newer.
 */
export class SessionController extends Model {
  state: SessionState;
  scope: AccountScope | null = null;
  /** From `signIn()` until its account is exposed, it fails or something newer supersedes it. */
  signingIn = false;

  private readonly authority: AuthAuthority | null;
  private readonly cleanups = new Set<AccountCleanup>();
  private readonly beforeSignOutHooks = new Set<BeforeSignOutHook>();
  private generation = 0;
  private restoring: Promise<void> | null = null;
  private unsubscribe: (() => void) | null = null;
  /** Tail of the transition queue; never rejects. */
  private queue: Promise<void> = Promise.resolve();
  /** The newest transition that hasn't been exposed yet. */
  private pending: { target: Target; done: Promise<void> } | null = null;
  /**
   * Set by a sign-out that clears credentials. Until an account is established again, observed identities
   * are stale (an SDK event queued before the clear), so they can't bring the signed-out account back.
   */
  private credentialsCleared = false;
  private readonly requests: CleanupRequests = { signOut: () => void this.signOut() };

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

  /**
   * Registers a bounded hook that runs BEFORE credentials are cleared on explicit sign-out (e.g., to
   * unregister a push device token while the bearer session is still valid). Failures never block sign-out.
   */
  onBeforeSignOut(hook: BeforeSignOutHook): () => void {
    this.beforeSignOutHooks.add(hook);
    return () => void this.beforeSignOutHooks.delete(hook);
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

  /**
   * Password sign-in from `signedOut` with a normalized phone. The authority stores the session; this then
   * establishes the account explicitly through the transition queue. That is the only way back after a
   * credential-clearing sign-out, whose stale-identity fence ignores the SDK's own sign-in event. While a
   * sign-in runs, observed identities are left to its result. Resolves once the account is exposed.
   */
  async signIn(phone: string, password: string): Promise<SignInResult> {
    const authority = this.authority;
    if (!authority || this.state !== "signedOut" || this.signingIn) return { ok: false, failure: "unavailable" };
    const generation = this.generation;
    this.signingIn = true;
    this.changed();
    let identity: SessionIdentity;
    try {
      identity = await authority.signIn(phone, password);
    } catch (error) {
      if (generation !== this.generation) return { ok: false, failure: "cancelled" };
      // Keep stale SDK events from a rejected sign-in from reviving an unverified session.
      this.credentialsCleared = true;
      this.signingIn = false;
      this.changed();
      return { ok: false, failure: error instanceof SignInFailure ? error.kind : "other" };
    }
    // Superseded (a sign-out queued behind this sign-in clears its session; teardown keeps it for restore).
    if (generation !== this.generation) return { ok: false, failure: "cancelled" };
    await this.transition({ kind: "account", identity });
    return this.scope?.userId === identity.userId ? { ok: true } : { ok: false, failure: "cancelled" };
  }

  /** Signs out only while `scope` is still current, so a late 401 from an earlier account is ignored. */
  async signOutFrom(scope: AccountScope): Promise<void> {
    if (!scope.isActive || scope !== this.scope) return;
    await this.signOut();
  }

  /**
   * User or definitive sign-out: ends the scope first so nothing in flight can touch the next account,
   * then clears credentials and runs cleanups before the signed-out state is exposed. Resolves once it is.
   */
  signOut(): Promise<void> {
    if (!this.authority) return Promise.resolve();
    const pending = this.pending;
    if (pending?.target.kind === "signedOut" && pending.target.clearCredentials) return settled(pending.done);
    return this.transition({ kind: "signedOut", clearCredentials: true });
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.generation += 1;
    this.pending = null;
    this.signingIn = false;
    const scope = this.scope;
    this.scope = null;
    scope?.end();
  }

  private async runRestore(authority: AuthAuthority): Promise<void> {
    const generation = this.generation;
    let identity: SessionIdentity | null = null;
    let failure: AuthFailureKind | null = null;
    try {
      identity = await authority.restoreSession();
    } catch (error) {
      failure = error instanceof AuthFailure ? error.kind : "unavailable";
    }
    if (generation !== this.generation || this.state !== "restoring") return;

    if (identity) return this.transition({ kind: "account", identity });
    // Also clears a rejected session the SDK kept, so the next launch doesn't retry it.
    if (failure === "signedOut") return this.transition({ kind: "signedOut", clearCredentials: true });
    // Unavailable or a discarded refresh: offer Retry, never an endless spinner.
    this.state = "restoreFailed";
    this.changed();
  }

  private observed(identity: SessionIdentity | null): void {
    if (this.state === "unconfigured" || this.state === "restoring" || this.signingIn) return;
    if (identity && this.credentialsCleared) return;
    const desired = identity?.userId ?? null;
    if (desired === null && this.state === "restoreFailed") return; // Credentials kept; Retry decides.
    const target = this.pending?.target;
    const current = target
      ? target.kind === "account"
        ? target.identity.userId
        : null
      : this.state === "authenticated"
        ? (this.scope?.userId ?? null)
        : null;
    if (desired === current) return;
    // A different account (or none) now owns the stored session: end the previous account's work first.
    void this.transition(identity ? { kind: "account", identity } : { kind: "signedOut", clearCredentials: false });
  }

  private transition(target: Target): Promise<void> {
    const generation = ++this.generation;
    this.credentialsCleared = target.kind === "signedOut" ? this.credentialsCleared || target.clearCredentials : false;
    const ended = this.scope;
    this.scope = null;
    const notify = this.state !== "ending";
    this.state = "ending";
    const authority = this.authority;
    const run = async () => {
      if (target.kind === "signedOut" && target.clearCredentials && ended) {
        await this.runBeforeSignOut(ended);
      }
      if (target.kind === "signedOut" && target.clearCredentials && authority) {
        try {
          await authority.signOut();
        } catch {}
      }
      await this.runCleanups(ended);
      if (generation !== this.generation) return; // Superseded: the newer transition exposes its result.
      this.pending = null;
      this.signingIn = false; // Any exposed result ends a sign-in.
      if (target.kind === "account") {
        this.scope = new AccountScope(target.identity.userId);
        this.state = "authenticated";
      } else {
        this.state = "signedOut";
      }
      this.changed();
    };
    const done = this.queue.then(run, run);
    this.queue = done.catch(() => {});
    this.pending = { target, done };
    // Both abort handlers and subscribers can synchronously queue another transition.
    ended?.end();
    if (notify) this.changed();
    return settled(done);
  }

  private async runBeforeSignOut(scope: AccountScope): Promise<void> {
    for (const hook of [...this.beforeSignOutHooks]) {
      try {
        await hook(scope);
      } catch {}
    }
  }

  private async runCleanups(scope: AccountScope | null): Promise<void> {
    if (!scope) return;
    for (const cleanup of [...this.cleanups]) {
      try {
        await cleanup(scope, this.requests);
      } catch {}
    }
  }
}

const settled = (done: Promise<void>): Promise<void> => done.catch(() => {});
