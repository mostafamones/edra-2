import { Model } from "../core/model.ts";
import { parseDeepLink, type DeepLinkOptions } from "./deepLinks.ts";
import type { PendingInvitation, PendingInvitationStore } from "./pendingInvitation.ts";

/** The subset of React Native `Linking` the intake needs; injectable for tests. */
export interface LinkSource {
  getInitialURL(): Promise<string | null | undefined>;
  addEventListener(type: "url", handler: (event: { url: string }) => void): { remove(): void };
}

/** The latest intake outcome, without the URL itself (it may carry a secret). */
export type IntakeEvent =
  | { type: "invitation"; invitation: PendingInvitation; sequence: number }
  | { type: "invalidInvitation"; sequence: number }
  | { type: "storageFailed"; sequence: number };

/**
 * Receives URLs from cold launch and while running, keeps recognised invitations as the pending
 * invitation and announces each outcome once. Unsupported URLs (including the dev client's own) are
 * ignored. Routing is decided by the navigator from `lastEvent`, never from the raw URL.
 */
export class LinkIntake extends Model {
  pending: PendingInvitation | null = null;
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
  private tail: Promise<void> = Promise.resolve();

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

  /** The invitation was consumed (explicit connection acknowledged) or cancelled by the student. */
  clearPending(): Promise<void> {
    return this.enqueue(async () => {
      this.pending = null;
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
    try {
      this.pending = await this.store.save(result.link.invitation);
    } catch {
      this.emit({ type: "storageFailed", sequence: ++this.sequence });
      return;
    }
    this.emit({ type: "invitation", invitation: this.pending, sequence: ++this.sequence });
  }

  /** Serializes intake work; one failure never blocks later work. */
  private enqueue(work: () => Promise<void>): Promise<void> {
    const next = this.tail.then(work, work);
    this.tail = next.catch(() => {});
    return next;
  }

  private emit(event: IntakeEvent): void {
    this.lastEvent = event;
    this.changed();
  }
}
