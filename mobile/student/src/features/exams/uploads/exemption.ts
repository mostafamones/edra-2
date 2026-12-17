import type { PresentationKind, PresentationSource } from "../departures.ts";

/**
 * App-initiated presentations of the exam uploads panel (document picker, photo library, camera, scanner). The
 * exam lifecycle registers this registry as a `PresentationSource` (`ExamServices.addPresentationSource`) so an
 * absence that starts while a picker is up, or within the grace window after it returns, never counts as a
 * departure. Call `begin(kind)` immediately before launching the picker (or its permission prompt) and the returned
 * `end()` when it resolves, is cancelled or throws. An exemption that is never ended expires after `MAX_MS`, so a
 * lost callback cannot exempt a later deliberate departure.
 */

export const GRACE_MS = 2_000;
export const MAX_MS = 10 * 60_000;

export class PresentationRegistry implements PresentationSource {
  private readonly now: () => number;
  private readonly open = new Map<number, { kind: PresentationKind; startedAt: number }>();
  private readonly ended: { startedAt: number; endedAt: number }[] = [];
  private nextId = 1;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  begin(kind: PresentationKind): () => void {
    const id = this.nextId++;
    const startedAt = this.now();
    this.open.set(id, { kind, startedAt });
    return () => {
      const entry = this.open.get(id);
      if (!entry) return;
      this.open.delete(id);
      this.ended.push({ startedAt: entry.startedAt, endedAt: Math.min(this.now(), entry.startedAt + MAX_MS) });
      if (this.ended.length > 16) this.ended.shift();
    };
  }

  /** Runs `launch` as one presentation. */
  async run<T>(kind: PresentationKind, launch: () => Promise<T>): Promise<T> {
    const end = this.begin(kind);
    try {
      return await launch();
    } finally {
      end();
    }
  }

  /** True when a presentation was up at `atMs` (bounded by `MAX_MS`) or ended less than `GRACE_MS` before it. */
  covers(atMs: number): boolean {
    for (const entry of this.open.values()) {
      if (atMs >= entry.startedAt && atMs - entry.startedAt < MAX_MS) return true;
    }
    return this.ended.some((entry) => atMs >= entry.startedAt && atMs < entry.endedAt + GRACE_MS);
  }

  get presenting() {
    return this.covers(this.now());
  }

  /** Forgets everything (the exam screen closed). */
  clear() {
    this.open.clear();
    this.ended.length = 0;
  }
}

/** The process-wide registry the exam screen registers once with `ExamServices.addPresentationSource`. */
export const examPresentations = new PresentationRegistry();
