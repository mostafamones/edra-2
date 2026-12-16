import {
  isRefusal,
  type CheckpointReceipt,
  type LessonRef,
  type Material,
  type PlaybackFailure,
  type PlaybackRefusal,
  type PlaybackService,
  type ProgressSession,
  type StreamMaterial,
  type YouTubeMaterial,
} from "../../api/studentPlayback.ts";
import { systemClock, type Clock } from "../../core/clock.ts";
import { Model } from "../../core/model.ts";
import type { AccountScope } from "../../core/scope.ts";
import { CheckpointQueue } from "./checkpointQueue.ts";
import type { PlaybackPreferences } from "./preferences.ts";
import { WatchTracker } from "./watchTracker.ts";

/**
 * One playback of one lesson video (explanation or answer item). Owns the credentials, the progress
 * session, renewal and the checkpoint queue; the view only renders `phase`/`source` and reports what the
 * native player does. Nothing is stored on the device.
 *
 * Authority: every authorization, renewal and checkpoint is rechecked by the server. Any refusal stops
 * playback at once: the source is dropped (the view unmounts the native player), credentials are discarded,
 * tracking stops and `onRefused` asks the owner to read the lesson again. A full progress bar grants nothing.
 *
 * Lifetime: bound to an `AccountScope`. When the account ends, everything is discarded without another
 * request. `close()` (leaving the player) saves what is pending once, then stops.
 */

/** The lesson item to play. The owner passes ids from the lesson detail, never credentials. */
export type PlayerItem = Readonly<{ academyId: string; lessonId: string; itemId: string; title: string }>;

/** Transient failures the student can retry; the place is kept. */
export type PlayerFailure = "provider" | "unavailable" | "rate_limited" | "network" | "playback";

export type PlayerPhase =
  | Readonly<{ kind: "loading" }>
  | Readonly<{ kind: "ready" }>
  /** Ready but without provider media: unavailable, retried only on request. */
  | Readonly<{ kind: "placeholder" }>
  /** The item authorized as a document: the owner opens it in its document viewer. */
  | Readonly<{ kind: "document" }>
  | Readonly<{ kind: "failed"; failure: PlayerFailure }>
  | Readonly<{ kind: "refused"; refusal: PlaybackRefusal }>
  /** The account ended or the player closed. */
  | Readonly<{ kind: "closed" }>;

/** What the view should load. A new `key` means replace the native source and start at `startAt`. */
export type PlayerSource = Readonly<{ key: number; material: StreamMaterial | YouTubeMaterial; startAt: number; autoplay: boolean }>;

/** Tracking of the current playback: `pending` until a session opens; `untracked` earns no watch credit. */
export type TrackingState = "pending" | "tracked" | "untracked";

/** Commands the model sends to the mounted native surface. */
export interface PlayerSurface {
  play(): void;
  pause(): void;
  seekTo(seconds: number): void;
  setRate(rate: number): void;
}

export type PlayerProgress = Readonly<{
  itemId: string;
  watchedSeconds: number;
  durationSeconds: number;
  positionSeconds: number;
  /** The server's 90% unique-watch completion. */
  completed: boolean;
}>;

export type PlayerCallbacks = Readonly<{
  /** After every acknowledged checkpoint. */
  onProgress?: (progress: PlayerProgress) => void;
  /** Playback stopped by the server; read the lesson again for its state. */
  onRefused?: (refusal: PlaybackRefusal) => void;
}>;

export type PlayerModelOptions = Readonly<{
  service: PlaybackService;
  scope: AccountScope;
  item: PlayerItem;
  preferences: PlaybackPreferences;
  /** The lesson detail's saved position, used only until the progress session answers. */
  resumeHint?: number | null;
  callbacks?: PlayerCallbacks;
  clock?: Clock;
}>;

/** Renew this long before `expires_at`. */
export const RENEW_LEAD_MS = 60_000;
const MIN_RENEW_MS = 5_000;
const MAX_RENEW_MS = 14 * 60_000;
const RETRY_DELAYS_MS = [5_000, 10_000, 30_000] as const;
export const CHECKPOINT_INTERVAL_MS = 5_000;
/** Player errors are retried with fresh credentials this many times before the student is asked. */
const ERROR_RECOVERIES = 2;
/** A resume position this close to the end starts over. */
const RESTART_NEAR_END_SECONDS = 3;

export class PlayerModel extends Model {
  readonly item: PlayerItem;
  private readonly options: PlayerModelOptions;
  private readonly clock: Clock;
  private readonly tracker = new WatchTracker();
  /** Aborts this player's reads (authorization, session); checkpoints use only the account scope. */
  private controller = new AbortController();
  private readonly detachScope: () => void;

  private currentPhase: PlayerPhase = { kind: "loading" };
  private currentSource: PlayerSource | null = null;
  private material: StreamMaterial | YouTubeMaterial | null = null;
  /** Renewed stream credentials waiting for a pause or an error to be swapped in. */
  private pendingMaterial: StreamMaterial | null = null;
  private session: ProgressSession | null = null;
  private queue: CheckpointQueue | null = null;
  private tracking: TrackingState = "pending";
  private receipt: CheckpointReceipt | null = null;

  private surface: PlayerSurface | null = null;
  private sourceKey = 0;
  private readyKey = -1;
  private positionSeconds = 0;
  private durationSeconds: number | null = null;
  private isPlaying = false;
  private isFinished = false;
  private lastFlushAt = 0;
  private errorRecoveries = 0;

  private renewTimer: unknown = null;
  private sessionTimer: unknown = null;
  private renewAttempt = 0;
  private sessionAttempt = 0;
  private generation = 0;
  private closed = false;

  constructor(options: PlayerModelOptions) {
    super();
    this.options = options;
    this.item = options.item;
    this.clock = options.clock ?? systemClock;
    const onEnd = () => this.discard();
    options.scope.signal.addEventListener("abort", onEnd, { once: true });
    this.detachScope = () => options.scope.signal.removeEventListener("abort", onEnd);
    if (options.resumeHint && options.resumeHint > 0) this.positionSeconds = options.resumeHint;
  }

  get phase(): PlayerPhase {
    return this.currentPhase;
  }

  get source(): PlayerSource | null {
    return this.currentSource;
  }

  get trackingState(): TrackingState {
    return this.tracking;
  }

  get position(): number {
    return this.positionSeconds;
  }

  /** The measured duration (server's when tracked, else the player's), or `null` before it is known. */
  get duration(): number | null {
    return this.session?.durationSeconds ?? this.durationSeconds;
  }

  get playing(): boolean {
    return this.isPlaying;
  }

  /** The video reached its end in this playback. */
  get finished(): boolean {
    return this.isFinished;
  }

  get progress(): PlayerProgress | null {
    const receipt = this.receipt;
    return receipt
      ? { itemId: this.item.itemId, watchedSeconds: receipt.watchedSeconds, durationSeconds: receipt.durationSeconds, positionSeconds: receipt.positionSeconds, completed: receipt.completed }
      : null;
  }

  get speed(): number {
    return this.options.preferences.speed;
  }

  /** Authorizes and opens the progress session. Safe to call again to retry from a failure. */
  start(): void {
    if (this.closed) return;
    const generation = this.restartGeneration();
    this.renewAttempt = 0;
    this.sessionAttempt = 0;
    this.setPhase({ kind: "loading" });
    const lesson = this.lessonRef();
    const service = this.options.service;
    void Promise.all([service.authorize(lesson, this.item.itemId), service.openProgressSession(lesson, this.item.itemId)]).then(
      ([authorization, session]) => {
        if (!this.current(generation)) return;
        if (!authorization.ok) return this.fail(authorization.failure);
        const material = authorization.value;
        if (material.kind === "document" || material.source === "placeholder") {
          this.clearCredentials();
          return this.setPhase({ kind: material.kind === "document" ? "document" : "placeholder" });
        }
        if (!session.ok && isRefusal(session.failure)) return this.refuse(session.failure);
        this.applySession(session.ok ? session.value : null, session.ok ? null : session.failure, generation);
        this.load(material, this.resumeAt(), false);
        this.scheduleRenewal(material, generation);
      },
    );
  }

  /** Retry after a transient failure or a placeholder (only on the student's request). */
  retry(): void {
    if (this.closed || this.currentPhase.kind === "refused") return;
    this.errorRecoveries = 0;
    this.start();
  }

  attach(surface: PlayerSurface): void {
    this.surface = surface;
    surface.setRate(this.speed);
  }

  detach(surface: PlayerSurface): void {
    if (this.surface === surface) this.surface = null;
    this.tracker.interrupted();
  }

  // MARK: Commands from the view

  togglePlay(): void {
    if (!this.surface || !this.currentSource) return;
    if (this.isPlaying) this.surface.pause();
    else {
      if (this.isFinished) this.seekTo(0);
      this.surface.play();
    }
  }

  seekTo(seconds: number): void {
    if (!this.surface || !this.currentSource) return;
    const max = this.duration ?? Number.POSITIVE_INFINITY;
    const target = Math.min(Math.max(0, seconds), max);
    this.tracker.seeked();
    this.surface.seekTo(target);
    this.positionSeconds = target;
    // Playing on from the target: the range starts there, never bridging the jump.
    if (this.isPlaying && this.tracking !== "untracked") this.tracker.sample(target, true, this.speed, this.clock.now());
    if (target < max) this.isFinished = false;
    this.changed();
  }

  skip(deltaSeconds: number): void {
    this.seekTo(this.positionSeconds + deltaSeconds);
  }

  cycleSpeed(): void {
    const speed = this.options.preferences.cycleSpeed();
    this.surface?.setRate(speed);
    this.changed();
  }

  // MARK: Reports from the native surface

  /** A time sample from the native player. */
  timeUpdate(position: number, playing: boolean): void {
    const source = this.currentSource;
    // Samples from before the new source reached its start position are stale.
    if (!source || source.key !== this.readyKey || !Number.isFinite(position)) return;
    const now = this.clock.now();
    // Playing on well past the recovery point: later errors are new errors.
    if (playing && this.errorRecoveries > 0 && position - source.startAt >= 5) this.errorRecoveries = 0;
    if (this.tracking !== "untracked") this.tracker.sample(position, playing, this.speed, now);
    this.positionSeconds = position;
    if (playing && now - this.lastFlushAt >= CHECKPOINT_INTERVAL_MS) this.flush();
    this.changed();
  }

  playingChanged(playing: boolean): void {
    if (playing === this.isPlaying) return;
    this.isPlaying = playing;
    if (playing) {
      this.isFinished = false;
      this.lastFlushAt = this.clock.now();
      // Start the range at the known position so the first half second isn't lost.
      if (this.tracking !== "untracked") this.tracker.sample(this.positionSeconds, true, this.speed, this.lastFlushAt);
    } else {
      this.tracker.interrupted();
      this.flush();
      this.swapPendingMaterial(false);
    }
    this.changed();
  }

  /** The native player measured the duration (used only when the server has none). */
  durationKnown(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds === this.durationSeconds) return;
    this.durationSeconds = seconds;
    this.changed();
  }

  /** The source can play at its start position: time samples count from now on. */
  sourceReady(key: number): void {
    if (this.currentSource?.key === key) this.readyKey = key;
  }

  /** Reached the end. Resolves after the final checkpoint settles (bounded), so a reread sees completion. */
  async playbackEnded(): Promise<void> {
    if (!this.currentSource) return;
    this.isPlaying = false;
    this.isFinished = true;
    const end = this.duration ?? this.positionSeconds;
    if (this.tracking !== "untracked") this.tracker.sample(end, true, this.speed, this.clock.now());
    this.tracker.interrupted();
    this.positionSeconds = end;
    this.changed();
    await this.drain(5_000);
  }

  /**
   * The native player failed (often an expired or refused signed URL). Authorize again, which also rechecks
   * access, and continue at the current position; after repeated failures ask the student.
   */
  playbackError(): void {
    if (!this.currentSource || this.closed) return;
    const wasPlaying = this.isPlaying;
    this.isPlaying = false;
    this.tracker.interrupted();
    if (this.errorRecoveries >= ERROR_RECOVERIES) {
      this.dropSource();
      return this.setPhase({ kind: "failed", failure: "playback" });
    }
    this.errorRecoveries += 1;
    if (this.swapPendingMaterial(wasPlaying)) return;
    void this.renew(this.generation, wasPlaying, true);
  }

  /** Fullscreen or another surface paused the JS clock; the next sample starts fresh unless it's continuous. */
  surfaceInterrupted(): void {
    this.tracker.interrupted();
  }

  // MARK: Lifecycle

  /** The app left the foreground: no background playback; save now. */
  background(): void {
    this.surface?.pause();
    this.tracker.interrupted();
    this.flush();
  }

  /** Back in the foreground: renew right away if the credentials lapsed meanwhile. */
  foreground(): void {
    const material = this.material;
    if (!material || this.closed) return;
    if (Date.parse(material.expiresAt) - this.clock.now() <= RENEW_LEAD_MS) {
      this.clearRenewTimer();
      void this.renew(this.generation, false, false);
    }
  }

  /** Saves pending progress, bounded by `timeoutMs`. Use before navigating away from a finished video. */
  async drain(timeoutMs: number): Promise<void> {
    this.flushPositionNow();
    await this.queue?.drain(this.positionSeconds, timeoutMs);
  }

  /** Leaving the player: save what is pending once (bounded), then stop everything. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.detachScope();
    this.controller.abort();
    this.clearTimers();
    const queue = this.queue;
    if (queue && this.options.scope.isActive) {
      void queue.drain(this.positionSeconds, 10_000).then(() => queue.stop(false));
    } else queue?.stop(false);
    this.queue = null;
    this.clearCredentials();
    this.tracker.clear();
    this.setPhase({ kind: "closed" });
  }

  // MARK: Internals

  private lessonRef(): LessonRef {
    return { scope: this.options.scope, academyId: this.item.academyId, lessonId: this.item.lessonId, signal: this.controller.signal };
  }

  /** Checkpoints are not cancelled by closing the player: only the account ending stops them. */
  private checkpointRef(): LessonRef {
    return { scope: this.options.scope, academyId: this.item.academyId, lessonId: this.item.lessonId };
  }

  private restartGeneration(): number {
    this.generation += 1;
    this.clearTimers();
    return this.generation;
  }

  private current(generation: number): boolean {
    return generation === this.generation && !this.closed && this.options.scope.isActive;
  }

  private resumeAt(): number {
    const duration = this.duration;
    const position = this.session?.positionSeconds ?? this.positionSeconds;
    if (!(position > 0)) return 0;
    if (duration !== null && position >= duration - RESTART_NEAR_END_SECONDS) return 0;
    return position;
  }

  private load(material: StreamMaterial | YouTubeMaterial, startAt: number, autoplay: boolean): void {
    this.material = material;
    this.pendingMaterial = null;
    this.sourceKey += 1;
    this.tracker.seeked();
    this.positionSeconds = startAt;
    this.currentSource = { key: this.sourceKey, material, startAt, autoplay };
    this.setPhase({ kind: "ready" });
  }

  /** Swaps renewed stream credentials in at the current position. Returns whether it did. */
  private swapPendingMaterial(autoplay: boolean): boolean {
    const pending = this.pendingMaterial;
    if (!pending || !this.currentSource) return false;
    this.load(pending, this.positionSeconds, autoplay);
    return true;
  }

  private applySession(session: ProgressSession | null, failure: PlaybackFailure | null, generation: number): void {
    this.queue?.stop(true);
    this.queue = null;
    this.session = null;
    if (session && session.tracked) {
      this.session = session;
      this.tracking = "tracked";
      this.queue = new CheckpointQueue({
        session,
        tracker: this.tracker,
        clock: this.clock,
        save: (sessionId, checkpoint) => this.options.service.saveCheckpoint(this.checkpointRef(), sessionId, checkpoint),
        onReceipt: (receipt) => this.received(receipt),
        onStopped: (stopped) => this.queueStopped(stopped, generation),
      });
      if (this.tracker.hasPending) this.flush();
    } else if (session || (failure?.kind === "progress" && failure.reason === "duration") || failure?.kind === "invalid") {
      this.untrack();
    } else if (failure && failure.kind !== "cancelled") {
      // Opening failed for now: keep collecting ranges and open it in the background.
      this.tracking = "pending";
      const delay = RETRY_DELAYS_MS[Math.min(this.sessionAttempt, RETRY_DELAYS_MS.length - 1)];
      this.sessionAttempt += 1;
      this.sessionTimer = this.clock.setTimeout(() => {
        this.sessionTimer = null;
        void this.reopenSession(generation);
      }, delay);
    }
    this.changed();
  }

  private async reopenSession(generation: number): Promise<void> {
    if (!this.current(generation)) return;
    const result = await this.options.service.openProgressSession(this.lessonRef(), this.item.itemId);
    if (!this.current(generation)) return;
    if (!result.ok && isRefusal(result.failure)) return this.refuse(result.failure);
    if (result.ok) this.sessionAttempt = 0;
    this.applySession(result.ok ? result.value : null, result.ok ? null : result.failure, generation);
  }

  private untrack(): void {
    this.tracking = "untracked";
    this.session = null;
    this.tracker.clear();
  }

  private received(receipt: CheckpointReceipt): void {
    this.receipt = receipt;
    this.changed();
    this.options.callbacks?.onProgress?.(this.progress!);
  }

  private queueStopped(failure: PlaybackFailure, generation: number): void {
    if (!this.current(generation)) return;
    if (isRefusal(failure)) return this.refuse(failure);
    if (failure.kind !== "progress") return;
    this.queue = null;
    switch (failure.reason) {
      case "session":
        // Unknown session: a new one carries the unacknowledged ranges (restored by the queue).
        void this.reopenSession(generation);
        return;
      case "content_changed": {
        // The video was replaced: its ranges and credentials belong to the old media.
        this.tracker.clear();
        this.session = null;
        this.tracking = "pending";
        this.start();
        return;
      }
      case "duration":
        this.untrack();
        this.changed();
    }
  }

  private flush(): void {
    this.lastFlushAt = this.clock.now();
    this.queue?.flush(this.positionSeconds);
  }

  private flushPositionNow(): void {
    this.tracker.interrupted();
    this.flush();
  }

  private scheduleRenewal(material: StreamMaterial | YouTubeMaterial, generation: number): void {
    this.clearRenewTimer();
    const remaining = Date.parse(material.expiresAt) - this.clock.now() - RENEW_LEAD_MS;
    const delay = Math.min(MAX_RENEW_MS, Math.max(MIN_RENEW_MS, remaining));
    this.renewTimer = this.clock.setTimeout(() => {
      this.renewTimer = null;
      void this.renew(generation, false, false);
    }, delay);
  }

  /**
   * Authorizes the same item again. Success replaces the credentials (a stream swaps in at the next pause or
   * error, or now when `swapNow`); a different source is loaded at once. A refusal stops playback.
   */
  private async renew(generation: number, autoplay: boolean, swapNow: boolean): Promise<void> {
    if (!this.current(generation)) return;
    const result = await this.options.service.authorize(this.lessonRef(), this.item.itemId);
    if (!this.current(generation)) return;
    if (!result.ok) {
      const failure = result.failure;
      if (failure.kind === "cancelled") return;
      if (isRefusal(failure)) return this.refuse(failure);
      if (swapNow) {
        // The player already failed and there are no fresh credentials: ask the student.
        this.dropSource();
        return this.setPhase({ kind: "failed", failure: transientKind(failure) });
      }
      const delay = RETRY_DELAYS_MS[Math.min(this.renewAttempt, RETRY_DELAYS_MS.length - 1)];
      this.renewAttempt += 1;
      this.clearRenewTimer();
      this.renewTimer = this.clock.setTimeout(() => {
        this.renewTimer = null;
        void this.renew(generation, false, false);
      }, delay);
      return;
    }
    this.renewAttempt = 0;
    const material = result.value;
    if (material.kind === "document" || material.source === "placeholder") {
      this.dropSource();
      return this.setPhase({ kind: material.kind === "document" ? "document" : "placeholder" });
    }
    const current = this.material;
    if (material.source === "youtube") {
      // The embed doesn't carry credentials: renewal is an access recheck unless the video changed.
      if (current?.source !== "youtube" || current.youtubeId !== material.youtubeId) this.load(material, swapNow ? this.positionSeconds : 0, autoplay);
      else this.material = material;
    } else if (current?.source !== "stream") {
      this.load(material, 0, autoplay);
    } else if (swapNow || !this.isPlaying) {
      this.load(material, this.positionSeconds, autoplay);
    } else {
      this.pendingMaterial = material;
      this.material = { ...current, expiresAt: material.expiresAt };
    }
    this.scheduleRenewal(material, generation);
  }

  private fail(failure: PlaybackFailure): void {
    if (failure.kind === "cancelled") return;
    if (isRefusal(failure)) return this.refuse(failure);
    this.setPhase({ kind: "failed", failure: transientKind(failure) });
  }

  /** Stops playback for good and discards credentials and unsaved ranges; the owner rereads the lesson. */
  private refuse(refusal: PlaybackRefusal): void {
    this.restartGeneration();
    this.controller.abort();
    this.controller = new AbortController();
    this.queue?.stop(false);
    this.queue = null;
    this.session = null;
    this.tracker.clear();
    this.dropSource();
    this.setPhase({ kind: "refused", refusal });
    this.options.callbacks?.onRefused?.(refusal);
  }

  /** The account ended: discard everything; no request is sent for it. */
  private discard(): void {
    if (this.closed) return;
    this.closed = true;
    this.controller.abort();
    this.clearTimers();
    this.queue?.stop(false);
    this.queue = null;
    this.session = null;
    this.tracker.clear();
    this.dropSource();
    this.receipt = null;
    this.setPhase({ kind: "closed" });
  }

  private dropSource(): void {
    this.surface?.pause();
    this.isPlaying = false;
    this.currentSource = null;
    this.clearCredentials();
  }

  private clearCredentials(): void {
    this.material = null;
    this.pendingMaterial = null;
    this.currentSource = null;
  }

  private clearRenewTimer(): void {
    if (this.renewTimer !== null) this.clock.clearTimeout(this.renewTimer);
    this.renewTimer = null;
  }

  private clearTimers(): void {
    this.clearRenewTimer();
    if (this.sessionTimer !== null) this.clock.clearTimeout(this.sessionTimer);
    this.sessionTimer = null;
  }

  private setPhase(phase: PlayerPhase): void {
    this.currentPhase = phase;
    this.changed();
  }
}

function transientKind(failure: PlaybackFailure): PlayerFailure {
  switch (failure.kind) {
    case "provider":
    case "rate_limited":
    case "network":
      return failure.kind;
    default:
      return "unavailable";
  }
}

/** Material that the player can render (for owners that pre-check an item). */
export function isPlayable(material: Material): material is StreamMaterial | YouTubeMaterial {
  return material.kind === "video" && material.source !== "placeholder";
}
