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
 * rendering a guess. The unit page and lesson detail (`LessonDetailsService`) share the row and summary
 * decoders.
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

// ---------------------------------------------------------------------------------------------------------
// Unit page and lesson detail (web/docs/api/student-lessons.md#unit-page, #lesson-detail)

/** The owning academy as echoed by a unit or lesson read. */
export type AcademyRef = Readonly<{ id: string; name: string; slug: string; access: AcademyAccess }>;

/** A nested section inside a unit, with its own counts over the scope. */
export type UnitSection = Readonly<{
  kind: "section";
  id: string;
  title: string;
  artwork: CurriculumArtwork;
  lessons: LessonCounts;
  children: readonly UnitNode[];
}>;

export type UnitNode = UnitSection | LessonRow;

export type UnitPage = Readonly<{
  scope: LessonScope;
  academy: AcademyRef & Readonly<{ artwork: CurriculumArtwork }>;
  truncated: boolean;
  unit: UnitSummary;
  /** Section ids to open the first time (path to the Continue lesson and, in Show all, the spotlight lesson). */
  expand: readonly string[];
  /** Sections and lessons in authored tree order. */
  children: readonly UnitNode[];
}>;

export const LESSON_ITEM_KINDS = ["explanation", "document", "assessment", "answer"] as const;
/** Material (`explanation` video, `document`) and related work (`assessment`, its `answer` material), in teaching order. */
export type LessonItemKind = (typeof LESSON_ITEM_KINDS)[number];
export type AssessmentKind = "assignment" | "exam";

export type LessonItemProgress = Readonly<{
  completed: boolean;
  watchedSeconds: number | null;
  durationSeconds: number | null;
  /** The saved resume position. */
  positionSeconds: number | null;
}>;

export type LessonItem = Readonly<{
  id: string;
  kind: LessonItemKind;
  title: string;
  /** The server's current answer for this item; every later playback, document or assessment request is authorized again. */
  available: boolean;
  /** Assessment and answer items only. */
  assessmentKind: AssessmentKind | null;
  assessmentId: string | null;
  progress: LessonItemProgress | null;
}>;

export type Prerequisite = Readonly<{
  /** `access`: a required lesson's previous activation; `assignment`/`exam`: selected work of it, officially submitted. */
  kind: "access" | "assignment" | "exam";
  lessonId: string;
  lessonTitle: string;
  assessmentId: string | null;
  title: string;
  satisfied: boolean;
}>;

export type LessonDetail = Readonly<{
  id: string;
  title: string;
  description: string;
  /** Lesson artwork, already resolved to the nearest published curriculum artwork. */
  artwork?: CurriculumArtwork;
  /** Never `upcoming`: upcoming lessons have no detail (404). */
  state: Exclude<LessonState, "upcoming">;
  lockReason: LockReason | null;
  blocker: LessonRow["blocker"];
  access: Readonly<{ status: AccessStatus; expiresAt: string | null }>;
  accessDays: number;
  /** The academy's annual self-service extension is unused; eligibility still needs expired, unrevoked access. */
  extensionAvailable: boolean;
  /** The coupon type this lesson accepts, else `null`. */
  couponType: string | null;
  prerequisitesMet: boolean;
  prerequisites: readonly Prerequisite[];
  progress: Readonly<{ completed: number; total: number }> | null;
  items: readonly LessonItem[];
}>;

export type LessonRef = Readonly<{ id: string; title: string }>;

export type LessonPage = Readonly<{
  academy: AcademyRef;
  lesson: LessonDetail;
  /** Ancestor sections (the unit first) and the Next lesson in authored order. */
  place: Readonly<{ path: readonly LessonRef[]; next: LessonRef | null }>;
}>;

/** `LEARNING_UNAVAILABLE` reasons: the academy's access, or `unavailable` when the database refused the read. */
export const LEARNING_REASONS = ["suspended", "not_started", "no_current_year", "unavailable"] as const;
export type LearningReason = (typeof LEARNING_REASONS)[number];

/**
 * A unit or lesson read's failure.
 * - `not_found`: 404, not visible in this scope, not a unit, or the academy isn't connected. Return to the list.
 * - `learning_unavailable`: 403 with `reason`. Clear protected lesson data for the academy and show its state.
 * - The rest as for the library (`not_connected` never occurs here).
 */
export type DetailFailure = Exclude<LessonsFailure, "not_connected"> | "not_found" | "learning_unavailable";

export type DetailResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; error: DetailFailure; reason?: LearningReason }>;

export type UnitCall = Readonly<{ scope: AccountScope; academyId: string; unitId: string; show: LessonScope; signal?: AbortSignal }>;
export type LessonCall = Readonly<{ scope: AccountScope; academyId: string; lessonId: string; signal?: AbortSignal }>;

export interface LessonDetailsService {
  unit(call: UnitCall): Promise<DetailResult<UnitPage>>;
  lesson(call: LessonCall): Promise<DetailResult<LessonPage>>;
}

/** The library, unit page and lesson detail, as one bearer service. */
export type StudentLessonsService = LessonsService & LessonDetailsService;

export const unitPath = (academyId: string, unitId: string) => `api/v1/student/academies/${academyId}/units/${unitId}`;
export const lessonPath = (academyId: string, lessonId: string) => `api/v1/student/academies/${academyId}/lessons/${lessonId}`;

function decodeAcademyRef(value: unknown): AcademyRef {
  const body = read.object(value);
  return {
    id: read.string(field(body, "id"), UUID),
    name: read.string(field(body, "name"), NON_BLANK),
    slug: read.string(field(body, "slug")),
    access: read.oneOf(field(body, "access"), ACADEMY_ACCESS),
  };
}

function decodeNodes(value: unknown, seen: Set<string>): UnitNode[] {
  if (!Array.isArray(value)) throw new TypeError("children expected");
  return value.map((raw) => {
    const kind = read.object(raw).kind;
    let node: UnitNode;
    if (kind === "lesson") node = decodeLessonRow(raw);
    else if (kind === "section") {
      const body = read.object(raw);
      node = {
        kind: "section",
        id: read.string(field(body, "id"), UUID),
        title: read.string(field(body, "title"), NON_BLANK),
        artwork: decodeArtwork(field(body, "artwork")),
        lessons: decodeCounts(field(body, "lessons")),
        children: decodeNodes(field(body, "children"), seen),
      };
    } else throw new TypeError("unknown node kind");
    // Each section and lesson appears once in a tree.
    if (seen.has(node.id)) throw new TypeError("duplicate node");
    seen.add(node.id);
    return node;
  });
}

/**
 * Validates a unit page for the request that produced it: the echoed scope, academy and unit must match, and
 * the tree holds each node once.
 */
export function decodeUnitPage(json: unknown, request: Readonly<{ academyId: string; unitId: string; show: LessonScope }>): UnitPage {
  const body = read.object(json);
  const scope = read.oneOf(field(body, "scope"), LESSON_SCOPES);
  if (scope !== request.show) throw new TypeError("scope mismatch");
  const rawAcademy = field(body, "academy");
  const academy = { ...decodeAcademyRef(rawAcademy), artwork: decodeArtwork(field(read.object(rawAcademy), "artwork")) };
  if (academy.id.toLowerCase() !== request.academyId.toLowerCase()) throw new TypeError("another academy");
  const unit = decodeUnitSummary(field(body, "unit"));
  if (unit.id.toLowerCase() !== request.unitId.toLowerCase()) throw new TypeError("another unit");
  const rawExpand = field(body, "expand");
  if (!Array.isArray(rawExpand)) throw new TypeError("expand expected");
  const expand = rawExpand.map((id) => read.string(id, UUID));
  const children = decodeNodes(field(body, "children"), new Set([unit.id]));
  return { scope, academy, truncated: boolean(field(body, "truncated")), unit, expand, children };
}

function decodeRef(value: unknown): LessonRef {
  const body = read.object(value);
  return { id: read.string(field(body, "id"), UUID), title: read.string(field(body, "title"), NON_BLANK) };
}

function seconds(value: unknown): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new TypeError("seconds expected");
  return value;
}

const PREREQUISITE_KINDS = ["access", "assignment", "exam"] as const;
const ASSESSMENT_KINDS = ["assignment", "exam"] as const;

function decodeItem(value: unknown): LessonItem {
  const body = read.object(value);
  const kind = read.oneOf(field(body, "kind"), LESSON_ITEM_KINDS);
  const assessmentKind = nullable(field(body, "assessment_kind"), (raw) => read.oneOf(raw, ASSESSMENT_KINDS));
  const assessmentId = nullable(field(body, "assessment_id"), (raw) => read.string(raw, UUID));
  const work = kind === "assessment" || kind === "answer";
  if (!work && (assessmentKind || assessmentId)) throw new TypeError("assessment on material");
  return {
    id: read.string(field(body, "id"), UUID),
    kind,
    title: read.string(field(body, "title")),
    available: boolean(field(body, "available")),
    assessmentKind,
    assessmentId,
    progress: nullable(field(body, "progress"), (raw) => {
      const item = read.object(raw);
      return {
        completed: boolean(field(item, "completed")),
        watchedSeconds: seconds(field(item, "watched_seconds")),
        durationSeconds: seconds(field(item, "duration_seconds")),
        positionSeconds: seconds(field(item, "position_seconds")),
      };
    }),
  };
}

function decodePrerequisite(value: unknown): Prerequisite {
  const body = read.object(value);
  return {
    kind: read.oneOf(field(body, "kind"), PREREQUISITE_KINDS),
    lessonId: read.string(field(body, "lesson_id"), UUID),
    lessonTitle: read.string(field(body, "lesson_title")),
    assessmentId: nullable(field(body, "assessment_id"), (raw) => read.string(raw, UUID)),
    title: read.string(field(body, "title")),
    satisfied: boolean(field(body, "satisfied")),
  };
}

/**
 * Validates lesson detail for the request that produced it: the echoed academy and lesson must match, the
 * state is never `upcoming`, and the lock reason and blocker follow the same invariants as a lesson row.
 */
export function decodeLessonPage(json: unknown, request: Readonly<{ academyId: string; lessonId: string }>): LessonPage {
  const body = read.object(json);
  const academy = decodeAcademyRef(field(body, "academy"));
  if (academy.id.toLowerCase() !== request.academyId.toLowerCase()) throw new TypeError("another academy");
  const raw = read.object(field(body, "lesson"));
  const state = read.oneOf(field(raw, "state"), LESSON_STATES);
  if (state === "upcoming") throw new TypeError("upcoming lesson detail");
  const lockReason = nullable(field(raw, "lock_reason"), (reason) => read.oneOf(reason, LOCK_REASONS));
  if ((state === "locked") !== (lockReason !== null)) throw new TypeError("lock reason mismatch");
  const blocker = nullable(field(raw, "blocker"), (value) => {
    const item = read.object(value);
    return {
      lessonId: nullable(field(item, "lesson_id"), (id) => read.string(id, UUID)),
      title: nullable(field(item, "title"), (title) => read.string(title)),
    };
  });
  if (blocker && lockReason !== "lesson_order") throw new TypeError("blocker without lesson order");
  const access = read.object(field(raw, "access"));
  const accessDays = count(field(raw, "access_days"));
  if (accessDays < 1) throw new TypeError("access days expected");
  const items = field(raw, "items");
  const prerequisites = field(raw, "prerequisites");
  if (!Array.isArray(items) || !Array.isArray(prerequisites)) throw new TypeError("lists expected");
  const decodedItems = items.map(decodeItem);
  if (new Set(decodedItems.map((item) => item.id)).size !== decodedItems.length) throw new TypeError("duplicate item");
  const lesson: LessonDetail = {
    id: read.string(field(raw, "id"), UUID),
    title: read.string(field(raw, "title"), NON_BLANK),
    description: read.string(field(raw, "description")),
    artwork: raw.artwork === undefined ? null : decodeArtwork(raw.artwork),
    state,
    lockReason,
    blocker,
    access: { status: read.oneOf(field(access, "status"), ACCESS_STATUS), expiresAt: nullable(field(access, "expires_at"), read.time) },
    accessDays,
    extensionAvailable: boolean(field(raw, "extension_available")),
    couponType: nullable(field(raw, "coupon_type"), (type) => read.string(type, NON_BLANK)),
    prerequisitesMet: boolean(field(raw, "prerequisites_met")),
    prerequisites: prerequisites.map(decodePrerequisite),
    progress: nullable(field(raw, "progress"), (value) => {
      const item = read.object(value);
      const progress = { completed: count(field(item, "completed")), total: count(field(item, "total")) };
      if (progress.completed > progress.total) throw new TypeError("completed exceeds total");
      return progress;
    }),
    items: decodedItems,
  };
  if (lesson.id.toLowerCase() !== request.lessonId.toLowerCase()) throw new TypeError("another lesson");
  const place = read.object(field(body, "place"));
  const path = field(place, "path");
  if (!Array.isArray(path)) throw new TypeError("path expected");
  return { academy, lesson, place: { path: path.map(decodeRef), next: nullable(field(place, "next"), decodeRef) } };
}

/** Maps a unit or lesson read's error by kind, status and stable code, never by message. */
export function detailFailureOf(error: unknown): Readonly<{ ok: false; error: DetailFailure; reason?: LearningReason }> {
  if (error instanceof ApiError && error.kind === "forbidden" && error.failure?.code === "LEARNING_UNAVAILABLE") {
    const details = error.failure.details;
    const raw = details && typeof details === "object" ? (details as Record<string, unknown>).reason : undefined;
    const reason = (LEARNING_REASONS as readonly unknown[]).includes(raw) ? (raw as LearningReason) : "unavailable";
    return { ok: false, error: "learning_unavailable", reason };
  }
  const failure = lessonsFailureOf(error);
  return { ok: false, error: failure.error === "not_connected" ? "not_found" : failure.error };
}

export class ApiLessonsService implements StudentLessonsService {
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

  async unit(call: UnitCall): Promise<DetailResult<UnitPage>> {
    if (!UUID.test(call.academyId) || !UUID.test(call.unitId)) return { ok: false, error: "not_found" };
    const request = { academyId: call.academyId, unitId: call.unitId, show: call.show };
    try {
      const value = await this.api.get(unitPath(call.academyId, call.unitId), {
        scope: call.scope,
        signal: call.signal,
        query: { show: call.show === "all" ? "all" : undefined },
        decode: (json) => decodeUnitPage(json, request),
      });
      return { ok: true, value };
    } catch (error) {
      return detailFailureOf(error);
    }
  }

  async lesson(call: LessonCall): Promise<DetailResult<LessonPage>> {
    if (!UUID.test(call.academyId) || !UUID.test(call.lessonId)) return { ok: false, error: "not_found" };
    const request = { academyId: call.academyId, lessonId: call.lessonId };
    try {
      const value = await this.api.get(lessonPath(call.academyId, call.lessonId), {
        scope: call.scope,
        signal: call.signal,
        decode: (json) => decodeLessonPage(json, request),
      });
      return { ok: true, value };
    } catch (error) {
      return detailFailureOf(error);
    }
  }
}
