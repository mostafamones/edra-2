import type { AccountScope } from "../core/scope.ts";
import { ApiError, apiPath, type ApiClient } from "./client.ts";
import { read, UUID } from "./publicClient.ts";

/**
 * Material authorization and watch progress for the player (web/docs/api/student-playback.md and
 * `student-playback.openapi.yaml`, a source contract with no deployment claimed):
 *
 * - `POST …/lessons/{lessonId}/items/{itemId}/authorization`: short-lived credentials. Repeat it to renew.
 * - `POST …/lessons/{lessonId}/progress-sessions`: one session per playback, with the saved resume position.
 * - `PUT …/progress-sessions/{sessionId}`: a checkpoint of ranges actually played, retried with the same
 *   sequence and body until acknowledged.
 *
 * Every call runs as the bearer session; the server rechecks academy, publication, access and the required
 * lesson order each time, so nothing here (or a full progress bar) grants anything. Coupons and the annual
 * extension are separate work and are not wrapped here.
 *
 * Credentials (signed URLs) are memory-only: never store, log or pass them outside the player.
 */

export type StreamMaterial = Readonly<{
  itemId: string;
  kind: "video";
  source: "stream";
  /** Signed HLS playlist. */
  streamUrl: string;
  thumbnailUrl: string;
  /** Signed WebVTT seek-preview storyboard. */
  /** Bunny Stream does not publish a WebVTT storyboard, so this is commonly null. */
  storyboardUrl: string | null;
  expiresAt: string;
}>;

export type YouTubeMaterial = Readonly<{ itemId: string; kind: "video"; source: "youtube"; youtubeId: string; expiresAt: string }>;

/** Ready, but without provider media: show it as unavailable, never retry in a loop. */
export type PlaceholderMaterial = Readonly<{ itemId: string; kind: "video"; source: "placeholder"; expiresAt: string }>;

/** Open immediately in the private document viewer; never store, cache or share the link. */
export type DocumentMaterial = Readonly<{ itemId: string; kind: "document"; url: string; expiresAt: string }>;

export type VideoMaterial = StreamMaterial | YouTubeMaterial | PlaceholderMaterial;
export type Material = VideoMaterial | DocumentMaterial;

export type ProgressSession = Readonly<{
  sessionId: string;
  itemId: string;
  /** `false` (YouTube with an unknown duration): play without checkpoints; no watch credit. */
  tracked: boolean;
  /** `null` exactly when untracked. */
  durationSeconds: number | null;
  /** The saved resume position. */
  positionSeconds: number;
}>;

/** `[from, to]` seconds of media actually played, `from < to`, within the duration. */
export type WatchedRange = readonly [number, number];

export type Checkpoint = Readonly<{ sequence: number; positionSeconds: number; ranges: readonly WatchedRange[] }>;

export type CheckpointReceipt = Readonly<{
  positionSeconds: number;
  /** Total unique watched seconds on the server. */
  watchedSeconds: number;
  durationSeconds: number;
  /** 90% unique coverage reached. */
  completed: boolean;
}>;

/**
 * Stops playback; discard the credentials and read the lesson again for its state:
 * - `access_required`: 403 LESSON_ACCESS_REQUIRED (expired, revoked or never granted).
 * - `order_required`: 409 LESSON_ORDER_REQUIRED (an earlier required lesson is unwatched).
 * - `material_unavailable`: 409 MATERIAL_UNAVAILABLE (not ready, replaced, wrong kind, not qualified).
 * - `learning_unavailable`: 403 LEARNING_UNAVAILABLE with `reason` (`suspended`, `not_started`,
 *   `no_current_year`, or `unavailable` when the database refused). Clear protected data for the academy.
 * - `not_found`: 404 (academy not connected, or lesson/item invisible). Return to the lesson list.
 * - `student_required`: 403 STUDENT_ACCOUNT_REQUIRED. `unauthenticated`: the session signs out.
 */
export type PlaybackRefusal =
  | Readonly<{ kind: "access_required" }>
  | Readonly<{ kind: "order_required" }>
  | Readonly<{ kind: "material_unavailable" }>
  | Readonly<{ kind: "learning_unavailable"; reason: string | null }>
  | Readonly<{ kind: "not_found" }>
  | Readonly<{ kind: "student_required" }>
  | Readonly<{ kind: "unauthenticated" }>;

/**
 * Progress-only refusals (409 PROGRESS_UNAVAILABLE), each with its own recovery:
 * - `session`: unknown, foreign or another lesson's session: open a new one.
 * - `content_changed`: the video was replaced: open a new session (and authorize again).
 * - `duration`: the duration can't be measured: play without tracking.
 */
export type ProgressRefusal = Readonly<{ kind: "progress"; reason: "session" | "content_changed" | "duration" }>;

/**
 * Keep the student's place and offer or schedule a retry:
 * - `provider`: 503 with `details.reason: provider`. `unavailable`: other 503/5xx, an uncoded error or a
 *   response that fails strict decoding. `rate_limited`: 429 (wait `retryAfter`). `network`: no answer; a
 *   checkpoint may have been applied, so resend it unchanged.
 * - `invalid`: 400 INVALID_REQUEST (a malformed checkpoint, or a range beyond the duration). Not retryable.
 * - `cancelled`: the caller or account ended; report nothing.
 */
export type TransientFailure =
  | Readonly<{ kind: "provider" }>
  | Readonly<{ kind: "unavailable" }>
  | Readonly<{ kind: "rate_limited"; retryAfter: number | null }>
  | Readonly<{ kind: "network" }>
  | Readonly<{ kind: "invalid" }>
  | Readonly<{ kind: "cancelled" }>;

export type PlaybackFailure = PlaybackRefusal | ProgressRefusal | TransientFailure;

export type PlaybackResult<T> = Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; failure: PlaybackFailure }>;

/** The owning academy, lesson and account of every call. */
export type LessonRef = Readonly<{ scope: AccountScope; academyId: string; lessonId: string; signal?: AbortSignal }>;

export interface PlaybackService {
  authorize(lesson: LessonRef, itemId: string): Promise<PlaybackResult<Material>>;
  openProgressSession(lesson: LessonRef, itemId: string): Promise<PlaybackResult<ProgressSession>>;
  saveCheckpoint(lesson: LessonRef, sessionId: string, checkpoint: Checkpoint): Promise<PlaybackResult<CheckpointReceipt>>;
}

/** Refusals that end playback (as opposed to progress-only or transient ones). */
export function isRefusal(failure: PlaybackFailure): failure is PlaybackRefusal {
  return !["progress", "provider", "unavailable", "rate_limited", "network", "invalid", "cancelled"].includes(failure.kind);
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const MAX_SECONDS = 43_200;

function field(body: Record<string, unknown>, key: string): unknown {
  if (!(key in body)) throw new TypeError(`${key} expected`);
  return body[key];
}

/** Signed provider URLs: HTTPS only, so a credential can't be sent in clear or to a non-web scheme. */
function httpsUrl(value: unknown): string {
  const text = read.string(value);
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new TypeError("url expected");
  }
  if (url.protocol !== "https:" || !url.hostname) throw new TypeError("https url expected");
  return text;
}

function seconds(value: unknown, positive = false): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || (positive && value === 0)) throw new TypeError("seconds expected");
  return value;
}

/** Strict decoding against the requested item: any other id, kind or shape is unreadable, never a guess. */
export function decodeMaterial(json: unknown, itemId: string): Material {
  const body = read.object(json);
  if (read.string(field(body, "item_id"), UUID).toLowerCase() !== itemId.toLowerCase()) throw new TypeError("another item");
  const expiresAt = read.time(field(body, "expires_at"));
  const kind = read.oneOf(field(body, "kind"), ["video", "document"] as const);
  if (kind === "document") return { itemId, kind, url: httpsUrl(field(body, "url")), expiresAt };
  const source = read.oneOf(field(body, "source"), ["stream", "youtube", "placeholder"] as const);
  switch (source) {
    case "stream":
      return {
        itemId,
        kind,
        source,
        streamUrl: httpsUrl(field(body, "stream_url")),
        thumbnailUrl: httpsUrl(field(body, "thumbnail_url")),
        storyboardUrl: field(body, "storyboard_url") === null ? null : httpsUrl(field(body, "storyboard_url")),
        expiresAt,
      };
    case "youtube":
      return { itemId, kind, source, youtubeId: read.string(field(body, "youtube_id"), YOUTUBE_ID), expiresAt };
    case "placeholder":
      return { itemId, kind, source, expiresAt };
  }
}

export function decodeProgressSession(json: unknown, itemId: string): ProgressSession {
  const body = read.object(json);
  if (read.string(field(body, "item_id"), UUID).toLowerCase() !== itemId.toLowerCase()) throw new TypeError("another item");
  const tracked = field(body, "tracked");
  if (typeof tracked !== "boolean") throw new TypeError("tracked expected");
  const rawDuration = field(body, "duration_seconds");
  const durationSeconds = rawDuration === null ? null : seconds(rawDuration, true);
  if (tracked !== (durationSeconds !== null)) throw new TypeError("tracked and duration disagree");
  return {
    sessionId: read.string(field(body, "session_id"), UUID),
    itemId,
    tracked,
    durationSeconds,
    positionSeconds: seconds(field(body, "position_seconds")),
  };
}

export function decodeReceipt(json: unknown): CheckpointReceipt {
  const body = read.object(json);
  const completed = field(body, "completed");
  if (typeof completed !== "boolean") throw new TypeError("completed expected");
  return {
    positionSeconds: seconds(field(body, "position_seconds")),
    watchedSeconds: seconds(field(body, "watched_seconds")),
    durationSeconds: seconds(field(body, "duration_seconds"), true),
    completed,
  };
}

/** Checks a checkpoint against the contract before it is sent, so an invalid body never spends a sequence. */
export function validCheckpoint(checkpoint: Checkpoint): boolean {
  const { sequence, positionSeconds, ranges } = checkpoint;
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 2_147_483_647) return false;
  if (!Number.isFinite(positionSeconds) || positionSeconds < 0 || positionSeconds > MAX_SECONDS) return false;
  if (ranges.length > 100) return false;
  return ranges.every(([from, to]) => Number.isFinite(from) && Number.isFinite(to) && from >= 0 && to <= MAX_SECONDS && from < to);
}

function reasonOf(details: unknown): string | null {
  if (typeof details !== "object" || details === null) return null;
  const reason = (details as Record<string, unknown>).reason;
  return typeof reason === "string" ? reason : null;
}

/** Maps a transport error by kind, status and stable code (never by message). */
export function playbackFailureOf(error: unknown): PlaybackFailure {
  if (!(error instanceof ApiError)) return { kind: "network" };
  const failure = error.failure;
  const code = failure?.code;
  switch (error.kind) {
    case "cancelled":
      return { kind: "cancelled" };
    case "network":
      return { kind: "network" };
    case "unauthenticated":
      return { kind: "unauthenticated" };
    case "unreadable":
      return { kind: "unavailable" };
    case "forbidden":
      if (code === "LESSON_ACCESS_REQUIRED") return { kind: "access_required" };
      if (code === "STUDENT_ACCOUNT_REQUIRED") return { kind: "student_required" };
      // LEARNING_UNAVAILABLE, or an uncoded 403: treat as lost learning access for this academy.
      return { kind: "learning_unavailable", reason: code === "LEARNING_UNAVAILABLE" ? reasonOf(failure?.details) : null };
    case "rejected": {
      const status = failure?.status ?? 0;
      if (status === 404) return { kind: "not_found" };
      if (status === 429 || code === "THROTTLED") return { kind: "rate_limited", retryAfter: failure?.retryAfter ?? null };
      if (code === "LESSON_ORDER_REQUIRED") return { kind: "order_required" };
      if (code === "MATERIAL_UNAVAILABLE") return { kind: "material_unavailable" };
      if (code === "PROGRESS_UNAVAILABLE") {
        const reason = reasonOf(failure?.details);
        if (reason === "session" || reason === "content_changed" || reason === "duration") return { kind: "progress", reason };
        return { kind: "unavailable" };
      }
      if (status === 400) return { kind: "invalid" };
      if (status === 503 && reasonOf(failure?.details) === "provider") return { kind: "provider" };
      return { kind: "unavailable" };
    }
  }
}

function lessonPath(lesson: LessonRef, ...rest: string[]): string {
  return apiPath("api", "v1", "student", "academies", lesson.academyId, "lessons", lesson.lessonId, ...rest);
}

function validIds(...ids: string[]): boolean {
  return ids.every((id) => UUID.test(id));
}

export class ApiPlaybackService implements PlaybackService {
  private readonly api: ApiClient;

  constructor(api: ApiClient) {
    this.api = api;
  }

  async authorize(lesson: LessonRef, itemId: string): Promise<PlaybackResult<Material>> {
    if (!validIds(lesson.academyId, lesson.lessonId, itemId)) return { ok: false, failure: { kind: "not_found" } };
    try {
      // A read-only POST: repeatable (it is how credentials renew), so no Idempotency-Key.
      const value = await this.api.post(lessonPath(lesson, "items", itemId, "authorization"), undefined, null, {
        scope: lesson.scope,
        signal: lesson.signal,
        decode: (json) => decodeMaterial(json, itemId),
      });
      return { ok: true, value };
    } catch (error) {
      return { ok: false, failure: playbackFailureOf(error) };
    }
  }

  async openProgressSession(lesson: LessonRef, itemId: string): Promise<PlaybackResult<ProgressSession>> {
    if (!validIds(lesson.academyId, lesson.lessonId, itemId)) return { ok: false, failure: { kind: "not_found" } };
    try {
      // Each call opens a new session; the caller opens one per playback, never per checkpoint retry.
      const value = await this.api.post(lessonPath(lesson, "progress-sessions"), { item_id: itemId }, null, {
        scope: lesson.scope,
        signal: lesson.signal,
        decode: (json) => decodeProgressSession(json, itemId),
      });
      return { ok: true, value };
    } catch (error) {
      return { ok: false, failure: playbackFailureOf(error) };
    }
  }

  async saveCheckpoint(lesson: LessonRef, sessionId: string, checkpoint: Checkpoint): Promise<PlaybackResult<CheckpointReceipt>> {
    if (!validIds(lesson.academyId, lesson.lessonId)) return { ok: false, failure: { kind: "not_found" } };
    if (!UUID.test(sessionId)) return { ok: false, failure: { kind: "progress", reason: "session" } };
    if (!validCheckpoint(checkpoint)) return { ok: false, failure: { kind: "invalid" } };
    const body = {
      sequence: checkpoint.sequence,
      position_seconds: checkpoint.positionSeconds,
      ranges: checkpoint.ranges.map(([from, to]) => [from, to]),
    };
    try {
      // The sequence is the retry identity: an identical resend after a lost response changes nothing.
      const value = await this.api.put(lessonPath(lesson, "progress-sessions", sessionId), body, null, {
        scope: lesson.scope,
        signal: lesson.signal,
        decode: decodeReceipt,
      });
      return { ok: true, value };
    } catch (error) {
      return { ok: false, failure: playbackFailureOf(error) };
    }
  }
}
