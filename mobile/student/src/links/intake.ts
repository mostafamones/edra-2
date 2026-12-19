import { Model } from "../core/model.ts";
import { parseDeepLink, type AuthenticatedDeepLink, type DeepLinkOptions } from "./deepLinks.ts";
import type { PendingInvitation, PendingInvitationStore } from "./pendingInvitation.ts";

/** The subset of React Native `Linking` the intake needs; injectable for tests. */
export interface LinkSource {
  getInitialURL(): Promise<string | null | undefined>;
  addEventListener(type: "url", handler: (event: { url: string }) => void): { remove(): void };
}

/**
 * What a scan or paste produced. `unsupported`: not an Edra invitation link (offer another). `invalid`: an
 * Edra invitation path with a malformed token. `storageFailed`: it couldn't be kept.
 */
export type AcceptResult = "accepted" | "invalid" | "unsupported" | "storageFailed";

/** The latest intake outcome, without the URL itself (it may carry a secret). */
export type IntakeEvent =
  | { type: "invitation"; invitation: PendingInvitation; sequence: number }
  | { type: "destination"; destination: AuthenticatedDeepLink; sequence: number }
  | { type: "invalidInvitation"; sequence: number }
  | { type: "storageFailed"; sequence: number };

/**
 * Receives URLs from cold launch and while running, keeps recognised invitations as the pending
 * invitation and announces each outcome once. Unsupported URLs (including the dev client's own) are
 * ignored. Routing is decided by the navigator from `lastEvent`, never from the raw URL.
 */
export class LinkIntake extends Model {
  pending: PendingInvitation | null = null;
  /** Authenticated in-app destination (e.g., notification or announcement tap). Memory-only, cleared on sign-out. */
  pendingDestination: AuthenticatedDeepLink | null = null;
  lastEvent: IntakeEvent | null = null;
  /** True once the stored pending invitation and the cold-launch URL have both been processed. */
  ready = false;

  private readonly store: PendingInvitationStore;
  private readonly options: DeepLinkOptions;
  private sequence = 0;
  private coldStart: Promise<void> | null = null;
  /** The cold-launch URL, while a duplicate live delivery of it during startup may still arrive. */
  private coldUrl: string | null = null;
  private subscription: { remove(): void } | null = null;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(store: PendingInvitationStore, options: DeepLinkOptions) {
    super();
    this.store = store;
    this.options = options;
  }

  /**
   * Subscribes to running links and, once per instance, processes the stored invitation and the cold-launch
   * URL. The cold-launch work is queued before any running link, so a newer link received during startup
   * is always processed after (and wins over) the older cold-launch URL. After `stop()`, `start()`
   * resubscribes without replaying the cold-launch URL.
   */
  start(source: LinkSource): Promise<void> {
    if (!this.subscription) {
      const subscription = source.addEventListener("url", ({ url }) => {
        if (this.subscription === subscription) void this.receive(url);
      });
      this.subscription = subscription;
    }
    this.coldStart ??= this.enqueue(async () => {
      const restored = await this.store.read();
      if (restored && this.pending === null) {
        this.pending = restored;
        this.changed();
      }
      let initial: string | null | undefined = null;
      try {
        initial = await source.getInitialURL();
      } catch {}
      if (initial) {
        this.coldUrl = initial;
        await this.process(initial);
      }
    }).then(() => {
      this.ready = true;
      this.changed();
    });
    return this.coldStart;
  }

  stop(): void {
    this.subscription?.remove();
    this.subscription = null;
  }

  /** Handles one URL from any source (OS link, paste, QR). Processed in arrival order. */
  receive(url: string): Promise<void> {
    const duringStartup = !this.ready;
    return this.enqueue(async () => {
      // Some platforms also deliver the cold-launch URL as a running link; process it once.
      if (duringStartup && url === this.coldUrl) {
        this.coldUrl = null;
        return;
      }
      await this.process(url);
    });
  }

  /**
   * A scanned QR value or pasted text, answered directly so the scanner and paste sheet can respond. The
   * text is parsed, never fetched or opened. Surrounding whitespace from a paste is ignored. A recognised
   * invitation replaces the pending one and is announced like any other link.
   */
  accept(text: string): Promise<AcceptResult> {
    return this.enqueue(async () => {
      const result = parseDeepLink(text.trim(), this.options);
      if (!result.ok) return result.reason;
      if (result.link.type !== "invitation") return "unsupported";
      try {
        this.pending = await this.store.save(result.link.invitation);
      } catch {
        this.emit({ type: "storageFailed", sequence: ++this.sequence });
        return "storageFailed";
      }
      this.emit({ type: "invitation", invitation: this.pending, sequence: ++this.sequence });
      return "accepted";
    });
  }

  /** Consumes the pending authenticated destination once navigated. */
  consumeDestination(): AuthenticatedDeepLink | null {
    const current = this.pendingDestination;
    if (!current) return null;
    this.pendingDestination = null;
    this.changed();
    return current;
  }

  /** Clears any queued authenticated destination (for sign-out or account change). */
  clearPendingDestination(): void {
    if (!this.pendingDestination) return;
    this.pendingDestination = null;
    this.changed();
  }

  /** The invitation was consumed (explicit connection acknowledged) or cancelled by the student. */
  clearPending(): Promise<void> {
    return this.enqueue(async () => {
      this.pending = null;
      this.lastEvent = null;
      this.changed();
      await this.store.clear().catch(() => {});
    });
  }

  private async process(url: string): Promise<void> {
    const result = parseDeepLink(url, this.options);
    if (!result.ok) {
      if (result.reason === "invalid") this.emit({ type: "invalidInvitation", sequence: ++this.sequence });
      return;
    }
    if (result.link.type !== "invitation") {
      this.pendingDestination = result.link;
      this.emit({ type: "destination", destination: result.link, sequence: ++this.sequence });
      return;
    }
    try {
      this.pending = await this.store.save(result.link.invitation);
    } catch {
      this.emit({ type: "storageFailed", sequence: ++this.sequence });
      return;
    }
    this.emit({ type: "invitation", invitation: this.pending, sequence: ++this.sequence });
  }

  /**
   * Clears the pending invitation only if it is still `invitation` (the same receipt object), so finishing
   * an older invitation never discards a newer link that arrived meanwhile.
   */
  clearIfPending(invitation: PendingInvitation, reason?: "invalid"): Promise<void> {
    return this.enqueue(async () => {
      if (this.pending !== invitation) return;
      this.pending = null;
      this.lastEvent = reason === "invalid" ? { type: "invalidInvitation", sequence: ++this.sequence } : null;
      this.changed();
      await this.store.clear().catch(() => {});
    });
  }

  /** Serializes intake work; one failure never blocks later work. */
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.tail.then(work, work);
    this.tail = next.catch(() => {});
    return next;
  }

  private emit(event: IntakeEvent): void {
    this.lastEvent = event;
    this.changed();
  }
}
