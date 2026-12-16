import type { AccountScope } from "../core/scope.ts";
import { ACADEMY_ACCESS, academiesFailureOf, type AcademiesFailure, type AcademyAccess } from "./academies.ts";
import type { ApiClient } from "./client.ts";
import { read, UUID } from "./publicClient.ts";

/**
 * Home for the signed-in student (`GET /api/v1/student/home`, web/docs/api/student-home.md): All academies
 * without `academy_id`, else one connected academy. Identity comes from the bearer session; the only client
 * input is a listed academy id. The response is validated whole, and an answer for another scope is refused,
 * so one academy's items never render under another selection.
 */

export type HomeAllowed = Readonly<{ learning: boolean; work: boolean; records: boolean; id: boolean }>;

export type HomeAcademy = Readonly<{
  id: string;
  name: string;
  /** Artwork catalog id (`<subject>/<slug>`); `null` or unknown ids use a built-in fallback. */
  bannerArtwork: string | null;
  bannerColor: string | null;
  startYear: number | null;
  access: AcademyAccess;
  hasStudentCode: boolean;
  /** Advisory; the server enforces every read. */
  allowed: HomeAllowed;
}>;

export type ContinueCard = Readonly<{
  academyId: string;
  /** `null` for a lesson outside any unit (use the academy artwork). */
  unit: Readonly<{ id: string; name: string; artwork: string | null; artworkColor: string | null }> | null;
  /** The lesson to resume directly; its own read rechecks access. */
  lesson: Readonly<{ id: string; title: string }>;
  /** Completed and total tracked items over the unit's lessons. */
  progress: Readonly<{ completed: number; total: number }>;
  lastActiveAt: string | null;
}>;

export type ClassItem = Readonly<{
  kind: "class";
  academyId: string;
  sessionId: string | null;
  scheduleId: string | null;
  title: string;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  live: boolean;
}>;

export type DeadlineItem = Readonly<{ kind: "assignment_due"; academyId: string; id: string; title: string; dueAt: string }>;

/** `opens` / `closes`: the availability edge falls today; `open`: the window spans today. Never an attempt timer. */
export type ExamPhase = "opens" | "closes" | "open";
export type ExamItem = Readonly<{ kind: "exam"; academyId: string; id: string; title: string; phase: ExamPhase; opensAt: string; closesAt: string | null }>;

export type TodayItem = ClassItem | DeadlineItem | ExamItem;

export type LatestResult = Readonly<{
  academyId: string;
  kind: "assignment" | "exam";
  id: string;
  title: string;
  /** Announced total and maximum (decimal strings). */
  total: string;
  maxScore: string;
  publishedAt: string;
}>;

export type ResultsSummary = Readonly<{ count: number; latest: LatestResult | null }>;
export type AttendanceSummary = Readonly<{ attended: number; total: number }>;

export const HOME_SOURCES = ["account", "notifications", "continue_learning", "today", "results", "attendance"] as const;
export type HomeSource = (typeof HOME_SOURCES)[number];

export type StudentHome = Readonly<{
  /** `null` = All academies. */
  academyId: string | null;
  /** Today in the academy time zone (`YYYY-MM-DD`). */
  date: string;
  timeZone: string;
  account: Readonly<{ name: string | null; avatarUrl: string | null }>;
  unread: number;
  academies: readonly HomeAcademy[];
  continueLearning: readonly ContinueCard[];
  nextClass: ClassItem | null;
  today: readonly TodayItem[];
  /** `null`: no academy in scope has a current record. */
  results: ResultsSummary | null;
  /** `null`: no in-person record in scope (hide Attendance). */
  attendance: AttendanceSummary | null;
  /** Sources that failed: show an error with retry for that part, never an empty state. */
  unavailable: readonly Readonly<{ section: HomeSource; academyId: string | null }>[];
}>;

/** Same failures as the academies contract; `not_connected` (404) means reload the academy list. */
export type StudentHomeFailure = AcademiesFailure;
export type StudentHomeResult = Readonly<{ ok: true; value: StudentHome }> | Readonly<{ ok: false; error: StudentHomeFailure }>;

export type StudentHomeCall = Readonly<{ scope: AccountScope; signal?: AbortSignal; /** `null` = All academies. */ academyId: string | null }>;

export interface StudentHomeService {
  read(call: StudentHomeCall): Promise<StudentHomeResult>;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DECIMAL = /^\d+(\.\d+)?$/;
const HEX = /^#[0-9a-fA-F]{6}$/;

const nullable = <T>(value: unknown, decode: (value: unknown) => T): T | null => (value === null ? null : decode(value));
const id = (value: unknown) => read.string(value, UUID);
const text = (value: unknown) => read.string(value, /\S/);
const bool = (value: unknown): boolean => {
  if (typeof value !== "boolean") throw new TypeError("boolean expected");
  return value;
};
const count = (value: unknown, minimum = 0): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum) throw new TypeError("count expected");
  return value;
};
const year = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isInteger(value)) throw new TypeError("year expected");
  return value;
};

function decodeAcademy(value: unknown): HomeAcademy {
  const academy = read.object(value);
  const allowed = read.object(academy.allowed);
  return {
    id: id(academy.id),
    name: text(academy.name),
    bannerArtwork: nullable(academy.banner_artwork, read.string),
    bannerColor: nullable(academy.banner_color, (color) => read.string(color, HEX)),
    startYear: nullable(academy.start_year, year),
    access: read.oneOf(academy.access, ACADEMY_ACCESS),
    hasStudentCode: bool(academy.has_student_code),
    allowed: { learning: bool(allowed.learning), work: bool(allowed.work), records: bool(allowed.records), id: bool(allowed.id) },
  };
}

function decodeCard(value: unknown): ContinueCard {
  const card = read.object(value);
  const unit = nullable(card.unit, read.object);
  const lesson = read.object(card.lesson);
  const progress = read.object(card.progress);
  const total = count(progress.total, 1);
  const completed = count(progress.completed);
  if (completed > total) throw new TypeError("progress expected");
  return {
    academyId: id(card.academy_id),
    unit: unit
      ? { id: id(unit.id), name: text(unit.name), artwork: nullable(unit.artwork, read.string), artworkColor: nullable(unit.artwork_color, (color) => read.string(color, HEX)) }
      : null,
    lesson: { id: id(lesson.id), title: text(lesson.title) },
    progress: { completed, total },
    lastActiveAt: nullable(card.last_active_at, read.time),
  };
}

function decodeClass(item: Record<string, unknown>): ClassItem {
  if (item.kind !== "class") throw new TypeError("class expected");
  return {
    kind: "class",
    academyId: id(item.academy_id),
    sessionId: nullable(item.session_id, id),
    scheduleId: nullable(item.schedule_id, id),
    title: text(item.title),
    startsAt: read.time(item.starts_at),
    endsAt: nullable(item.ends_at, read.time),
    location: nullable(item.location, read.string),
    live: bool(item.live),
  };
}

/** Today items of an unknown kind are skipped (a newer server), never guessed. */
function decodeToday(value: unknown): TodayItem | null {
  const item = read.object(value);
  switch (item.kind) {
    case "class":
      return decodeClass(item);
    case "assignment_due":
      return { kind: "assignment_due", academyId: id(item.academy_id), id: id(item.id), title: text(item.title), dueAt: read.time(item.due_at) };
    case "exam":
      if (item.phase === "closes" && item.closes_at === null) throw new TypeError("exam closing time expected");
      return {
        kind: "exam",
        academyId: id(item.academy_id),
        id: id(item.id),
        title: text(item.title),
        phase: read.oneOf(item.phase, ["opens", "closes", "open"] as const),
        opensAt: read.time(item.opens_at),
        closesAt: nullable(item.closes_at, read.time),
      };
    default:
      return null;
  }
}

function decodeResults(value: unknown): ResultsSummary {
  const results = read.object(value);
  const latest = nullable(results.latest, read.object);
  const resultCount = count(results.count);
  if ((resultCount === 0) !== (latest === null)) throw new TypeError("inconsistent latest result");
  if (latest && Number(read.string(latest.max_score, DECIMAL)) <= 0) throw new TypeError("positive maximum expected");
  return {
    count: resultCount,
    latest: latest
      ? {
          academyId: id(latest.academy_id),
          kind: read.oneOf(latest.kind, ["assignment", "exam"] as const),
          id: id(latest.id),
          title: text(latest.title),
          total: read.string(latest.total, DECIMAL),
          maxScore: read.string(latest.max_score, DECIMAL),
          publishedAt: read.time(latest.published_at),
        }
      : null,
  };
}

function decodeAttendance(value: unknown): AttendanceSummary {
  const attendance = read.object(value);
  const attended = count(attendance.attended);
  const total = count(attendance.total);
  if (attended > total) throw new TypeError("attendance expected");
  return { attended, total };
}

const array = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new TypeError("array expected");
  return value;
};

/**
 * Validates Home. `expectedAcademyId` (`null` for All academies) refuses an answer for another scope; every
 * item must belong to a listed academy, and for one academy to that academy.
 */
export function decodeStudentHome(json: unknown, expectedAcademyId: string | null): StudentHome {
  const body = read.object(json);
  const scope = read.object(body.scope);
  const academyId = nullable(scope.academy_id, id);
  if (academyId !== expectedAcademyId) throw new TypeError("another scope");
  const account = read.object(body.account);
  const records = read.object(body.records);
  const academies = array(body.academies).map(decodeAcademy);
  const listed = new Set(academies.map((academy) => academy.id));
  if (listed.size !== academies.length) throw new TypeError("duplicate academy");
  if (academyId !== null && !listed.has(academyId)) throw new TypeError("unlisted scope");
  const owned = (owner: string) => {
    if (!listed.has(owner) || (academyId !== null && owner !== academyId)) throw new TypeError("another academy");
  };
  const continueLearning = array(body.continue_learning).map(decodeCard);
  const nextClass = nullable(body.next_class, (value) => decodeClass(read.object(value)));
  const today = array(body.today).map(decodeToday).filter((item): item is TodayItem => item !== null);
  const results = nullable(records.results, decodeResults);
  for (const item of [...continueLearning, ...today, ...(nextClass ? [nextClass] : []), ...(results?.latest ? [results.latest] : [])]) owned(item.academyId);
  return {
    academyId,
    date: read.string(body.date, DATE),
    timeZone: read.oneOf(body.time_zone, ["Africa/Cairo"] as const),
    account: { name: nullable(account.name, read.string), avatarUrl: nullable(account.avatar_url, (url) => read.string(url, /^https:\/\//)) },
    unread: count(read.object(body.notifications).unread),
    academies,
    continueLearning,
    nextClass,
    today,
    results,
    attendance: nullable(records.attendance, decodeAttendance),
    // Unknown sources from a newer server are ignored.
    unavailable: array(body.unavailable).flatMap((value) => {
      const entry = read.object(value);
      if (!(HOME_SOURCES as readonly unknown[]).includes(entry.section)) return [];
      const owner = nullable(entry.academy_id, id);
      // Notifications span all connected academies even on a single-academy Home.
      if (owner !== null) {
        if (!listed.has(owner)) throw new TypeError("unlisted source");
        if (entry.section !== "notifications") owned(owner);
      }
      return [{ section: entry.section as HomeSource, academyId: owner }];
    }),
  };
}

export class ApiStudentHomeService implements StudentHomeService {
  private readonly api: ApiClient;

  constructor(api: ApiClient) {
    this.api = api;
  }

  async read({ scope, signal, academyId }: StudentHomeCall): Promise<StudentHomeResult> {
    // Only a listed academy's id is ever requested; anything else is refused before the request.
    if (academyId !== null && !UUID.test(academyId)) return { ok: false, error: "not_connected" };
    try {
      const value = await this.api.get("api/v1/student/home", {
        scope,
        signal,
        query: academyId === null ? undefined : { academy_id: academyId },
        decode: (json) => decodeStudentHome(json, academyId),
      });
      return { ok: true, value };
    } catch (error) {
      return academiesFailureOf(error);
    }
  }
}
