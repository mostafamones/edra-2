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
  private started: Promise<void> | null = null;
  private subscription: { remove(): void } | null = null;
  private tail: Promise<void> = Promise.resolve();

  constructor(store: PendingInvitationStore, options: DeepLinkOptions) {
    super();
    this.store = store;
    this.options = options;
  }

  /** Idempotent. Subscribes before reading the initial URL so no link is missed between the two. */
  start(source: LinkSource): Promise<void> {
    this.started ??= (async () => {
      this.subscription = source.addEventListener("url", ({ url }) => void this.receive(url));
      const restored = await this.store.read();
      if (restored && this.pending === null) {
        this.pending = restored;
        this.changed();
      }
      let initial: string | null | undefined = null;
      try {
        initial = await source.getInitialURL();
      } catch {}
      if (initial) await this.receive(initial);
      await this.tail;
      this.ready = true;
      this.changed();
    })();
    return this.started;
  }

  stop(): void {
    this.subscription?.remove();
    this.subscription = null;
  }

  /** Handles one URL from any source (OS link, paste, QR). Processed in arrival order. */
  receive(url: string): Promise<void> {
    const work = async () => {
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
    };
    this.tail = this.tail.then(work, work);
    return this.tail;
  }

  /** The invitation was consumed (explicit connection acknowledged) or cancelled by the student. */
  async clearPending(): Promise<void> {
    const work = async () => {
      this.pending = null;
      this.changed();
      await this.store.clear().catch(() => {});
    };
    this.tail = this.tail.then(work, work);
    return this.tail;
  }

  private emit(event: IntakeEvent): void {
    this.lastEvent = event;
    this.changed();
  }
}
