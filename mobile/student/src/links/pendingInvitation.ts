import type { SecureItems } from "../auth/secureStorage.ts";
import { isInvitationToken, type InvitationKind, type InvitationLink } from "./deepLinks.ts";

/**
 * An invitation received before the student could act on it. It survives app restarts, sign-in and
 * account setup so the destination is preserved, and is cleared only when consumed, cancelled, replaced
 * by a newer link or expired. It is a device-level intent, not account data: opening a link never joins,
 * and the trusted service resolves and rechecks it for whichever account later confirms.
 */
export type PendingInvitation = Readonly<InvitationLink & { receivedAt: number }>;

const receiptKeys = new WeakMap<PendingInvitation, number>();
let nextReceipt = 0;

/** A fresh React key per delivery, even for identical links received in the same millisecond. */
export function invitationKey(invitation: PendingInvitation): number {
  const key = receiptKeys.get(invitation) ?? ++nextReceipt;
  receiptKeys.set(invitation, key);
  return key;
}

/** Matches the web's pending student invite cookie lifetime (30 days). */
export const PENDING_INVITATION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const PENDING_INVITATION_KEY = "edra-student-pending-invitation";

type Stored = { v: 1; kind: InvitationKind; token: string; receivedAt: number };

/** Secure-storage persistence (the token is a bearer secret for the invitation). Serialized: last call wins. */
export class PendingInvitationStore {
  private readonly items: SecureItems;
  private readonly now: () => number;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(items: SecureItems, now: () => number = Date.now) {
    this.items = items;
    this.now = now;
  }

  read(): Promise<PendingInvitation | null> {
    return this.queue(async () => {
      let raw: string | null;
      try {
        raw = await this.items.getItemAsync(PENDING_INVITATION_KEY);
      } catch {
        return null;
      }
      if (!raw) return null;
      const value = decode(raw);
      const age = value ? this.now() - value.receivedAt : Number.POSITIVE_INFINITY;
      if (!value || age < 0 || age > PENDING_INVITATION_TTL_MS) {
        await this.items.deleteItemAsync(PENDING_INVITATION_KEY).catch(() => {});
        return null;
      }
      return value;
    });
  }

  /** Replaces any earlier invitation. */
  save(invitation: InvitationLink): Promise<PendingInvitation> {
    const value: PendingInvitation = Object.freeze({ kind: invitation.kind, token: invitation.token, receivedAt: this.now() });
    const stored: Stored = { v: 1, ...value };
    return this.queue(async () => {
      await this.items.setItemAsync(PENDING_INVITATION_KEY, JSON.stringify(stored));
      return value;
    });
  }

  clear(): Promise<void> {
    return this.queue(() => this.items.deleteItemAsync(PENDING_INVITATION_KEY));
  }

  private queue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.tail.then(work, work);
    this.tail = next.catch(() => {});
    return next;
  }
}

function decode(raw: string): PendingInvitation | null {
  try {
    const value = JSON.parse(raw) as Partial<Stored>;
    if (value.v !== 1 || (value.kind !== "student" && value.kind !== "booking")) return null;
    if (!isInvitationToken(value.token) || typeof value.receivedAt !== "number" || !Number.isFinite(value.receivedAt)) return null;
    return Object.freeze({ kind: value.kind, token: value.token, receivedAt: value.receivedAt });
  } catch {
    return null;
  }
}
