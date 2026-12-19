import type { AccountScope } from "../core/scope.ts";
import { ApiError, type ApiClient } from "./client.ts";
import { read, UUID } from "./publicClient.ts";

export const ATTENDANCE_PERIODS = ["30_days", "90_days", "academic_year"] as const;
export type AttendancePeriod = typeof ATTENDANCE_PERIODS[number];
export const ATTENDANCE_STATUSES = ["present", "late", "absent", "excused"] as const;
export type AttendanceStatus = typeof ATTENDANCE_STATUSES[number];

export type ClassTarget = Readonly<{
  academyId: string;
  sessionId: string | null;
  scheduleId: string | null;
  /** Home’s exact planned occurrence when known. */
  startsAt?: string;
}>;

type MarkedClass = Readonly<{ sessionId: string; title: string; startsAt: string; status: AttendanceStatus }>;
export type AttendanceRow = MarkedClass & Readonly<{
  academyId: string;
  mandatory: boolean;
  expected: boolean;
  replacementFor: readonly string[];
  madeUp: boolean;
}>;

export type AttendanceHistory = Readonly<{
  items: readonly AttendanceRow[];
  summary: Readonly<{
    attended: number;
    expected: number;
    rate: number | null;
    counts: Readonly<Record<AttendanceStatus, number>>;
  }>;
}>;

export type RelatedClass = MarkedClass & Readonly<{ relationship: "original" | "replacement" }>;
export type ClassMaterial = Readonly<{
  title: string;
  madeUp: boolean;
  lesson: Readonly<{ id: string; title: string; unitId: string | null }> | null;
}>;
export type AttendanceDetail = Omit<ClassTarget, "startsAt"> & Readonly<{
  title: string;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  status: AttendanceStatus | null;
  state: "planned" | "live" | "ended";
  mandatory: boolean;
  related: readonly RelatedClass[];
  materials: readonly ClassMaterial[];
}>;

type Call = Readonly<{ scope: AccountScope; signal?: AbortSignal }>;
export type AttendanceFailure = "unavailable" | "not_found" | "unauthenticated" | "forbidden" | "network" | "rate_limited" | "cancelled";
export type AttendanceResult<T> = Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: AttendanceFailure }>;
export interface AttendanceService {
  history(call: Call & Readonly<{ academyId: string | null; period: AttendancePeriod }>): Promise<AttendanceResult<AttendanceHistory>>;
  detail(call: Call & ClassTarget): Promise<AttendanceResult<AttendanceDetail>>;
}

const PATH = "api/v1/student/attendance";
const id = (value: unknown) => read.string(value, UUID);
const status = (value: unknown) => read.oneOf(value, ATTENDANCE_STATUSES);
const nullable = <T>(value: unknown, decode: (value: unknown) => T) => value === null ? null : decode(value);
const array = <T>(value: unknown, decode: (value: unknown) => T): T[] => {
  if (!Array.isArray(value)) throw new TypeError("array expected");
  return value.map(decode);
};
function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new TypeError("count expected");
  return value;
}
function bool(value: unknown): boolean {
  if (typeof value !== "boolean") throw new TypeError("boolean expected");
  return value;
}

function marked(value: Record<string, unknown>): MarkedClass {
  return { sessionId: id(value.session_id), title: read.string(value.title), startsAt: read.time(value.starts_at), status: status(value.status) };
}

export function decodeAttendanceHistory(value: unknown, academyId: string | null, period: AttendancePeriod): AttendanceHistory {
  const body = read.object(value);
  if (nullable(body.academy_id, id) !== academyId || body.period !== period || body.time_zone !== "Africa/Cairo") {
    throw new TypeError("attendance scope mismatch");
  }
  const items = array(body.items, (value) => {
    const row = read.object(value);
    const owner = id(row.academy_id);
    if (academyId !== null && owner !== academyId) throw new TypeError("class academy mismatch");
    return { ...marked(row), academyId: owner, mandatory: bool(row.mandatory), expected: bool(row.expected),
      replacementFor: array(row.replacement_for, read.time), madeUp: bool(row.made_up) };
  });
  const summary = read.object(body.summary);
  const attended = count(summary.attended);
  const expected = count(summary.expected);
  const rate = nullable(summary.rate, count);
  if (attended > expected || (rate === null) !== (expected === 0) || (rate !== null && rate > 100)) {
    throw new TypeError("invalid attendance summary");
  }
  const rawCounts = read.object(summary.counts);
  const counts = { present: count(rawCounts.present), late: count(rawCounts.late), absent: count(rawCounts.absent), excused: count(rawCounts.excused) };
  return { items, summary: { attended, expected, rate, counts } };
}

export function decodeAttendanceDetail(value: unknown, target: ClassTarget): AttendanceDetail {
  const body = read.object(value);
  const detail = read.object(body.detail);
  const academyId = id(body.academy_id);
  const sessionId = nullable(detail.session_id, id);
  const scheduleId = nullable(detail.schedule_id, id);
  if (academyId !== target.academyId || sessionId !== target.sessionId || scheduleId !== target.scheduleId || body.time_zone !== "Africa/Cairo") {
    throw new TypeError("class target mismatch");
  }
  const state = read.oneOf(detail.state, ["planned", "live", "ended"]);
  const mark = nullable(detail.status, status);
  const startsAt = read.time(detail.starts_at);
  if (target.startsAt && Date.parse(target.startsAt) !== Date.parse(startsAt)) throw new TypeError("class occurrence mismatch");
  if (state === "planned" ? !scheduleId || sessionId !== null || mark !== null : !sessionId || scheduleId !== null) {
    throw new TypeError("class state mismatch");
  }
  const related = array(detail.related, (value): RelatedClass => {
    const row = read.object(value);
    return { ...marked(row), relationship: read.oneOf(row.relationship, ["original", "replacement"]) };
  });
  const materials = array(detail.materials, (value): ClassMaterial => {
    const row = read.object(value);
    return {
      title: read.string(row.title),
      madeUp: bool(row.made_up),
      lesson: nullable(row.lesson, (value) => {
        const lesson = read.object(value);
        return { id: id(lesson.id), title: read.string(lesson.title), unitId: nullable(lesson.unit_id, id) };
      }),
    };
  });
  if (!mark && (materials.length || related.length)) throw new TypeError("unpublished class material");
  return {
    academyId, sessionId, scheduleId, state, status: mark, related, materials,
    title: read.string(detail.title), startsAt, endsAt: nullable(detail.ends_at, read.time),
    location: nullable(detail.location, read.string), mandatory: bool(detail.mandatory),
  };
}

function failure(error: unknown): AttendanceFailure {
  if (!(error instanceof ApiError)) return "unavailable";
  if (error.kind === "forbidden" || error.kind === "unauthenticated" || error.kind === "cancelled" || error.kind === "network") return error.kind;
  if (error.failure?.status === 404) return "not_found";
  if (error.failure?.status === 429) return "rate_limited";
  return "unavailable";
}

export class ApiAttendanceService implements AttendanceService {
  private readonly api: ApiClient;

  constructor(api: ApiClient) {
    this.api = api;
  }

  history({ scope, signal, academyId, period }: Parameters<AttendanceService["history"]>[0]) {
    return this.get(() => this.api.get(PATH, { scope, signal, query: { academy_id: academyId, period },
      decode: (value) => decodeAttendanceHistory(value, academyId, period) }));
  }

  detail({ scope, signal, ...target }: Parameters<AttendanceService["detail"]>[0]) {
    return this.get(() => this.api.get(PATH, { scope, signal, query: {
      academy_id: target.academyId, session_id: target.sessionId, schedule_id: target.scheduleId, starts_at: target.startsAt,
    }, decode: (value) => decodeAttendanceDetail(value, target) }));
  }

  private async get<T>(load: () => Promise<T>): Promise<AttendanceResult<T>> {
    try {
      return { ok: true, value: await load() };
    } catch (error) {
      return { ok: false, error: failure(error) };
    }
  }
}
