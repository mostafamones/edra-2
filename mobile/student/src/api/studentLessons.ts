import type { AccountScope } from "../core/scope.ts";
import { ACADEMY_ACCESS, type AcademyAccess } from "./academies.ts";
import { ApiError, type ApiClient } from "./client.ts";
import { read, UUID } from "./publicClient.ts";

/**
 * The Lessons library (`GET /api/v1/student/lessons[?show=all][&academy_id=…]`,
 * web/docs/api/student-lessons.md#library): one group per connected academy, in the academy selector's
 * order, with units (top-level curriculum sections) and lessons placed at a program root in authored order.
 * Identity, the annual record and every visibility rule come from the bearer session on the server; the
 * only client inputs are the scope and a connected academy id.
 *
 * Decoding is strict: an unknown kind, state or field shape rejects the whole response rather than
 * rendering a guess. `LessonRow` and the shared pieces are exported for the unit page (milestone 13).
 */

/** `mine` (default, My lessons): held lessons. `all` (Show all): also eligible and upcoming first publications. */
export const LESSON_SCOPES = ["mine", "all"] as const;
export type LessonScope = (typeof LESSON_SCOPES)[number];

export const LESSON_STATES = ["completed", "resume", "start", "locked", "upcoming", "expired", "revoked"] as const;
/** Access first, then the required-order gate, then progress. Progress never grants access. */
export type LessonState = (typeof LESSON_STATES)[number];
export type LockReason = "access" | "lesson_order";
export type AccessStatus = "locked" | "active" | "expired" | "revoked";

/** A bundled catalog artwork id and optional `#rrggbb` tint, or `null` for none (the built-in fallback). */
export type CurriculumArtwork = Readonly<{ id: string; color: string | null }> | null;

/** Over lessons visible in the scope: published `total`, `completed` of them and not yet released `upcoming`. */
export type LessonCounts = Readonly<{ completed: number; total: number; upcoming: number }>;

export type UnitSummary = Readonly<{
  kind: "unit";
  /** The top-level curriculum section id. */
  id: string;
  title: string;
  artwork: CurriculumArtwork;
  lessons: LessonCounts;
  /** The academy's Continue lesson when it is inside this unit. */
  continueLessonId: string | null;
}>;

export type LessonRow = Readonly<{
  kind: "lesson";
  id: string;
  title: string;
  state: LessonState;
  /** Only with `locked`. */
  lockReason: LockReason | null;
  /** Only with `lesson_order`: the earlier required lesson, or both fields null when the student can't see it. */
  blocker: Readonly<{ lessonId: string | null; title: string | null }> | null;
  /** `null` only for upcoming rows. */
  access: Readonly<{ status: AccessStatus; expiresAt: string | null }> | null;
  /** Completed of total items; `null` for upcoming rows. */
  progress: Readonly<{ completed: number; total: number }> | null;
  publishedAt: string | null;
  /** Upcoming only; shown in the academy's time zone (Africa/Cairo). */
  scheduledFor: string | null;
  artwork: CurriculumArtwork;
  /** The academy's most recently watched unfinished playable lesson. */
  continue: boolean;
}>;

export type LibraryEntry = UnitSummary | LessonRow;

/**
 * - `ok`: `entries` in authored order.
 * - `unavailable`: learning can't be read there now (`access` says why; `active` means the database refused).
 *   Never an empty library or a failure.
 * - `failed`: only this academy couldn't be read; retry it while the others stay usable.
 */
export type LibraryStatus = "ok" | "unavailable" | "failed";

export type LibraryAcademy = Readonly<{
  id: string;
  name: string;
  slug: string;
  access: AcademyAccess;
  status: LibraryStatus;
  artwork: CurriculumArtwork;
  /** Only the first 2,000 visible lessons were read. */
  truncated: boolean;
  /** Empty unless `status` is `ok`: protected entries are never kept for an unreadable academy. */
  entries: readonly LibraryEntry[];
}>;

export type Library = Readonly<{ scope: LessonScope; academies: readonly LibraryAcademy[] }>;

/**
 * - `not_connected`: 404, `academy_id` is not a connected academy (reload the academy list).
 * - `unauthenticated`: 401 after the transport's one refresh; the session signs out.
 * - `student_required`: 403 for staff accounts.
 * - `rate_limited`: 429; `unavailable`: 503, another refusal or a response that fails strict decoding.
 * - `network`: no answer. `cancelled`: show nothing.
 */
export type LessonsFailure = "not_connected" | "unauthenticated" | "student_required" | "rate_limited" | "unavailable" | "network" | "cancelled";

export type LessonsResult<T> = Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: LessonsFailure }>;

export type LibraryCall = Readonly<{
  scope: AccountScope;
  show: LessonScope;
  /** One connected academy; omit for All academies. */
  academyId?: string | null;
  signal?: AbortSignal;
}>;

export interface LessonsService {
  library(call: LibraryCall): Promise<LessonsResult<Library>>;
}

export const LIBRARY_PATH = "api/v1/student/lessons";

const HEX = /^#[0-9a-f]{6}$/;
const NON_BLANK = /\S/;
const LIBRARY_STATUS = ["ok", "unavailable", "failed"] as const;
const ACCESS_STATUS = ["locked", "active", "expired", "revoked"] as const;
const LOCK_REASONS = ["access", "lesson_order"] as const;

function field(body: Record<string, unknown>, key: string): unknown {
  if (!(key in body)) throw new TypeError(`${key} expected`);
  return body[key];
}

function nullable<T>(value: unknown, decode: (value: unknown) => T): T | null {
  return value === null ? null : decode(value);
}

function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new TypeError("count expected");
  return value;
}

function boolean(value: unknown): boolean {
  if (typeof value !== "boolean") throw new TypeError("boolean expected");
  return value;
}

export function decodeArtwork(value: unknown): CurriculumArtwork {
  if (value === null) return null;
  const body = read.object(value);
  return { id: read.string(field(body, "id"), NON_BLANK), color: nullable(field(body, "color"), (color) => read.string(color, HEX)) };
}

export function decodeCounts(value: unknown): LessonCounts {
  const body = read.object(value);
  const counts = { completed: count(field(body, "completed")), total: count(field(body, "total")), upcoming: count(field(body, "upcoming")) };
  if (counts.completed > counts.total) throw new TypeError("completed exceeds total");
  return counts;
}

export function decodeUnitSummary(value: unknown): UnitSummary {
  const body = read.object(value);
  if (field(body, "kind") !== "unit") throw new TypeError("unit expected");
  return {
    kind: "unit",
    id: read.string(field(body, "id"), UUID),
    title: read.string(field(body, "title"), NON_BLANK),
    artwork: decodeArtwork(field(body, "artwork")),
    lessons: decodeCounts(field(body, "lessons")),
    continueLessonId: nullable(field(body, "continue_lesson_id"), (id) => read.string(id, UUID)),
  };
}

/**
 * One lesson row. Besides shapes, the contract's invariants are checked: `lock_reason` exactly with
 * `locked`, a `blocker` only with `lesson_order`, upcoming rows carry a schedule and no access or progress,
 * and every other row carries access.
 */
export function decodeLessonRow(value: unknown): LessonRow {
  const body = read.object(value);
  if (field(body, "kind") !== "lesson") throw new TypeError("lesson expected");
  const state = read.oneOf(field(body, "state"), LESSON_STATES);
  const lockReason = nullable(field(body, "lock_reason"), (reason) => read.oneOf(reason, LOCK_REASONS));
  if ((state === "locked") !== (lockReason !== null)) throw new TypeError("lock reason mismatch");
  const blocker = nullable(field(body, "blocker"), (raw) => {
    const item = read.object(raw);
    return {
      lessonId: nullable(field(item, "lesson_id"), (id) => read.string(id, UUID)),
      title: nullable(field(item, "title"), (title) => read.string(title)),
    };
  });
  if (blocker && lockReason !== "lesson_order") throw new TypeError("blocker without lesson order");
  const access = nullable(field(body, "access"), (raw) => {
    const item = read.object(raw);
    return { status: read.oneOf(field(item, "status"), ACCESS_STATUS), expiresAt: nullable(field(item, "expires_at"), read.time) };
  });
  const progress = nullable(field(body, "progress"), (raw) => {
    const item = read.object(raw);
    const value = { completed: count(field(item, "completed")), total: count(field(item, "total")) };
    if (value.completed > value.total) throw new TypeError("completed exceeds total");
    return value;
  });
  const scheduledFor = nullable(field(body, "scheduled_for"), read.time);
  if (state === "upcoming" ? !scheduledFor || access || progress : !access) throw new TypeError("state shape mismatch");
  return {
    kind: "lesson",
    id: read.string(field(body, "id"), UUID),
    title: read.string(field(body, "title"), NON_BLANK),
    state,
    lockReason,
    blocker,
    access,
    progress,
    publishedAt: nullable(field(body, "published_at"), read.time),
    scheduledFor,
    artwork: decodeArtwork(field(body, "artwork")),
    continue: boolean(field(body, "continue")),
  };
}

function decodeEntry(value: unknown): LibraryEntry {
  const kind = read.object(value).kind;
  if (kind === "unit") return decodeUnitSummary(value);
  if (kind === "lesson") return decodeLessonRow(value);
  throw new TypeError("unknown entry kind");
}

function decodeAcademy(value: unknown): LibraryAcademy {
  const body = read.object(value);
  const status = read.oneOf(field(body, "status"), LIBRARY_STATUS);
  const raw = field(body, "entries");
  if (!Array.isArray(raw)) throw new TypeError("entries expected");
  const entries = raw.map(decodeEntry);
  if (new Set(entries.map((entry) => entry.id)).size !== entries.length) throw new TypeError("duplicate entry");
  return {
    id: read.string(field(body, "id"), UUID),
    name: read.string(field(body, "name"), NON_BLANK),
    slug: read.string(field(body, "slug")),
    access: read.oneOf(field(body, "access"), ACADEMY_ACCESS),
    status,
    artwork: decodeArtwork(field(body, "artwork")),
    truncated: boolean(field(body, "truncated")),
    entries: status === "ok" ? entries : [],
  };
}

/**
 * Validates the library for the request that produced it: the echoed scope must match, academies are
 * unique, and an `academy_id` request may only answer that academy.
 */
export function decodeLibrary(json: unknown, request: Readonly<{ show: LessonScope; academyId?: string | null }>): Library {
  const body = read.object(json);
  const scope = read.oneOf(field(body, "scope"), LESSON_SCOPES);
  if (scope !== request.show) throw new TypeError("scope mismatch");
  const raw = field(body, "academies");
  if (!Array.isArray(raw)) throw new TypeError("academies expected");
  const academies = raw.map(decodeAcademy);
  if (new Set(academies.map((academy) => academy.id)).size !== academies.length) throw new TypeError("duplicate academy");
  if (request.academyId != null && (academies.length !== 1 || academies[0]?.id !== request.academyId)) throw new TypeError("another academy");
  return { scope, academies };
}

/** Maps a transport error by kind, status and stable code, never by message. */
export function lessonsFailureOf(error: unknown): Readonly<{ ok: false; error: LessonsFailure }> {
  if (!(error instanceof ApiError)) return { ok: false, error: "network" };
  const failure = error.failure;
  switch (error.kind) {
    case "cancelled":
      return { ok: false, error: "cancelled" };
    case "network":
      return { ok: false, error: "network" };
    case "unauthenticated":
      return { ok: false, error: "unauthenticated" };
    case "unreadable":
      return { ok: false, error: "unavailable" };
    case "forbidden":
      return { ok: false, error: failure?.code === "STUDENT_ACCOUNT_REQUIRED" ? "student_required" : "unavailable" };
    case "rejected":
      if (failure?.status === 404) return { ok: false, error: "not_connected" };
      if (failure?.status === 429 || failure?.code === "THROTTLED") return { ok: false, error: "rate_limited" };
      return { ok: false, error: "unavailable" };
  }
}

export class ApiLessonsService implements LessonsService {
  private readonly api: ApiClient;

  constructor(api: ApiClient) {
    this.api = api;
  }

  async library(call: LibraryCall): Promise<LessonsResult<Library>> {
    if (call.academyId != null && !UUID.test(call.academyId)) return { ok: false, error: "not_connected" };
    const request = { show: call.show, academyId: call.academyId ?? null };
    try {
      const value = await this.api.get(LIBRARY_PATH, {
        scope: call.scope,
        signal: call.signal,
        // `mine` is the default; sending only what differs keeps the request minimal.
        query: { show: call.show === "all" ? "all" : undefined, academy_id: call.academyId ?? undefined },
        decode: (json) => decodeLibrary(json, request),
      });
      return { ok: true, value };
    } catch (error) {
      return lessonsFailureOf(error);
    }
  }
}
