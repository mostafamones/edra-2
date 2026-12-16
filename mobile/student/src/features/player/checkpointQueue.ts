import type { Checkpoint, CheckpointReceipt, PlaybackFailure, PlaybackResult, ProgressSession } from "../../api/studentPlayback.ts";
import type { Clock } from "../../core/clock.ts";
import type { WatchTracker } from "./watchTracker.ts";

/**
 * The checkpoint protocol of one tracked progress session (student-playback.md#watch-progress):
 *
 * - `sequence` starts at 1 and increases by one per new checkpoint; one checkpoint is in flight at a time.
 * - A checkpoint without an acknowledgement is resent with exactly the same sequence and body (after a
 *   timeout, a lost response, 429 or 5xx) until the server answers. Its ranges are kept until then; ranges
 *   played meanwhile wait for the next sequence. A sequence is never reused for different ranges.
 * - `400 INVALID_REQUEST` drops that checkpoint (it can never be accepted); the sequence stays spent.
 * - Progress refusals and playback refusals stop the queue and go to the owner, which decides whether to
 *   open a new session, play untracked or stop playback.
 */

export const RETRY_DELAYS_MS = [2_000, 5_000, 10_000, 30_000] as const;
/** A position-only checkpoint (no ranges) is worth sending once the position moved this far. */
const POSITION_STEP_SECONDS = 1;

export type CheckpointQueueOptions = Readonly<{
  session: ProgressSession;
  tracker: WatchTracker;
  clock: Clock;
  save: (sessionId: string, checkpoint: Checkpoint) => Promise<PlaybackResult<CheckpointReceipt>>;
  onReceipt: (receipt: CheckpointReceipt) => void;
  /** Any failure that stops the queue: a playback refusal, a progress refusal or cancellation. */
  onStopped: (failure: PlaybackFailure) => void;
}>;

export class CheckpointQueue {
  readonly session: ProgressSession;
  private readonly options: CheckpointQueueOptions;
  private sequence = 0;
  /** The checkpoint sent but not acknowledged: resent unchanged until it is. */
  private unacknowledged: Checkpoint | null = null;
  private inFlight: Promise<void> | null = null;
  private again = false;
  private latestPosition: number | null = null;
  private lastSentPosition: number;
  private retryTimer: unknown = null;
  private attempt = 0;
  private stopped = false;
  private waiters: (() => void)[] = [];

  constructor(options: CheckpointQueueOptions) {
    this.options = options;
    this.session = options.session;
    this.lastSentPosition = options.session.positionSeconds;
  }

  get isStopped(): boolean {
    return this.stopped;
  }

  /** Whether anything is unsaved: an unacknowledged checkpoint, played ranges or a moved position. */
  get isDirty(): boolean {
    return this.unacknowledged !== null || this.options.tracker.hasPending || this.positionMoved();
  }

  /** Saves what is pending, now. Coalesces with a checkpoint already in flight. */
  flush(position: number): void {
    if (this.stopped) return;
    this.latestPosition = this.clampPosition(position);
    if (this.inFlight) {
      this.again = true;
      return;
    }
    this.cancelRetry();
    this.send();
  }

  /**
   * Resolves once nothing is unsaved, the queue stopped, or `timeoutMs` passed. Used before advancing so
   * the server's completion (which gates the next lesson) has been reported.
   */
  drain(position: number, timeoutMs: number): Promise<void> {
    this.flush(position);
    if (this.stopped || (!this.inFlight && !this.isDirty)) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this.options.clock.clearTimeout(timer);
        this.waiters = this.waiters.filter((waiter) => waiter !== finish);
        resolve();
      };
      const timer = this.options.clock.setTimeout(finish, timeoutMs);
      this.waiters.push(finish);
    });
  }

  /**
   * Stops for good and returns the ranges that were never acknowledged to the tracker (when `keepRanges`),
   * so a replacement session can report them. Video replacement passes `false`: those ranges belong to the
   * old media.
   */
  stop(keepRanges: boolean): void {
    if (this.stopped) return;
    this.stopped = true;
    this.cancelRetry();
    if (keepRanges && this.unacknowledged) this.options.tracker.restore(this.unacknowledged.ranges);
    this.unacknowledged = null;
    this.release();
  }

  private send(): void {
    const checkpoint = this.unacknowledged ?? this.next();
    if (!checkpoint) {
      this.release();
      return;
    }
    this.unacknowledged = checkpoint;
    const session = this.session.sessionId;
    this.inFlight = this.options.save(session, checkpoint).then(
      (result) => this.settle(checkpoint, result),
      () => this.settle(checkpoint, { ok: false, failure: { kind: "network" } }),
    );
  }

  private next(): Checkpoint | null {
    const duration = this.session.durationSeconds;
    const ranges = this.options.tracker.take(duration);
    if (!ranges.length && !this.positionMoved()) return null;
    this.sequence += 1;
    const positionSeconds = this.latestPosition ?? this.lastSentPosition;
    return { sequence: this.sequence, positionSeconds, ranges };
  }

  private settle(checkpoint: Checkpoint, result: PlaybackResult<CheckpointReceipt>): void {
    this.inFlight = null;
    if (this.stopped) return this.release();
    if (result.ok) {
      this.unacknowledged = null;
      this.attempt = 0;
      this.lastSentPosition = checkpoint.positionSeconds;
      this.options.onReceipt(result.value);
      if (this.again || this.isDirty) {
        this.again = false;
        if (this.isDirty) return this.send();
      }
      return this.release();
    }
    const failure = result.failure;
    switch (failure.kind) {
      case "network":
      case "unavailable":
      case "provider":
      case "rate_limited": {
        // Unknown or refused-for-now: resend the identical checkpoint later. Never a new sequence for it.
        const fallback = RETRY_DELAYS_MS[Math.min(this.attempt, RETRY_DELAYS_MS.length - 1)];
        const delay = failure.kind === "rate_limited" && failure.retryAfter !== null ? Math.max(failure.retryAfter * 1000, fallback) : fallback;
        this.attempt += 1;
        this.again = false;
        this.retryTimer = this.options.clock.setTimeout(() => {
          this.retryTimer = null;
          if (!this.stopped && !this.inFlight) this.send();
        }, delay);
        return;
      }
      case "invalid":
        // It can never be accepted; its sequence stays spent and its ranges are dropped.
        this.unacknowledged = null;
        this.lastSentPosition = checkpoint.positionSeconds;
        if (this.again && this.isDirty) {
          this.again = false;
          return this.send();
        }
        return this.release();
      default:
        this.stop(failure.kind === "progress" && failure.reason === "session");
        this.options.onStopped(failure);
    }
  }

  private positionMoved(): boolean {
    return this.latestPosition !== null && Math.abs(this.latestPosition - this.lastSentPosition) >= POSITION_STEP_SECONDS;
  }

  private clampPosition(position: number): number {
    const max = this.session.durationSeconds ?? Number.POSITIVE_INFINITY;
    const value = Number.isFinite(position) ? Math.min(Math.max(position, 0), max) : 0;
    return Math.round(value * 1000) / 1000;
  }

  private cancelRetry(): void {
    if (this.retryTimer !== null) this.options.clock.clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private release(): void {
    if (!this.stopped && (this.inFlight || this.isDirty)) return;
    for (const waiter of this.waiters.splice(0)) waiter();
  }
}
