import { queryOptions } from "@tanstack/react-query";
import { loadStaffStudentLearning } from "@/modules/content";
import { loadStudentAttendance } from "@/modules/attendance";
import { loadStudentAssessments } from "@/modules/assessments";
import { academyDateTime } from "@/lib/academy-time";

export type StudentLearningData = Awaited<ReturnType<typeof loadStaffStudentLearning>>;
export type StudentUnit = StudentLearningData["units"][number];
export type StudentAssessmentData = Awaited<ReturnType<typeof loadStudentAssessments>>;
export type StudentAttendanceData = Awaited<ReturnType<typeof loadStudentAttendance>>;
export type StudentAttendanceRow = StudentAttendanceData[number];

export const studentLearningOptions = (academyId: string, recordId: string, page = 0, placement = "") => queryOptions({
  queryKey: ["learning", academyId, "staff-student", recordId, page, placement],
  queryFn: ({ signal }) => loadStaffStudentLearning(academyId, recordId, page * 24, signal), staleTime: 30_000,
});
export const studentAttendanceOptions = (academyId: string, yearId: string, recordId: string) => queryOptions({
  queryKey: ["attendance", academyId, "student", yearId, recordId],
  queryFn: ({ signal }) => loadStudentAttendance(academyId, yearId, recordId, signal), staleTime: 30_000,
});
export const studentAssessmentOptions = (academyId: string, recordId: string, page = 0) => queryOptions({
  queryKey: ["assessments", academyId, "student", recordId, page],
  queryFn: ({ signal }) => loadStudentAssessments(academyId, recordId, page * 24, signal),
  // Returning from marking must revalidate the result, as in the staff assessment list.
  staleTime: 0,
});
export const unitCompleted = (unit: StudentUnit) => unit.progress.total > 0 && unit.progress.completed === unit.progress.total;
export const expiredUnfinishedUnit = (units: StudentUnit[]) => units.find(unit => unit.access.status === "expired" && unit.progress.total > unit.progress.completed);
export const expiredUnfinishedUnits = (units: StudentUnit[]) => units.filter(unit => unit.access.status === "expired" && unit.progress.total > unit.progress.completed);

/** Prioritize only the loaded page. Never imply a complete-history ranking. */
export function learningPreview(units: StudentUnit[]) {
  const rank = (unit: StudentUnit) => unit.access.status === "expired" ? 0 : unit.access.status === "active" ? 1 : 2;
  const unfinished = units.filter(unit => !unitCompleted(unit)).sort((a, b) => rank(a) - rank(b)).slice(0, 2);
  return { unfinished, completed: units.filter(unitCompleted).slice(0, 3 - unfinished.length) };
}
export const awaitingMarking = (items: StudentAssessmentData["items"]) => items.filter(item => !item.complete && (item.work === "submitted" || item.work === "late"));
export const pendingCorrections = (items: StudentAssessmentData["items"]) => items.filter(item => item.publicationState === "pending_correction");
export const missingAssessments = (items: StudentAssessmentData["items"]) => items.filter(item => item.work === "not_received" || item.work === "missing");

export type AttendanceWeek = {
  week: string;
  sessions: number;
  attended: number;
  counted: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  rate: number | null;
};

const DAY_MS = 86_400_000;

/** Sunday-start calendar date ("YYYY-MM-DD") in the academy time zone. */
function sundayOf(iso: string): string {
  const [year, month, day] = academyDateTime(iso).date.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  const sunday = new Date(Date.UTC(year, month - 1, day - utc.getUTCDay()));
  return sunday.toISOString().slice(0, 10);
}

function addDays(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * Buckets finalized mandatory attendance into continuous Sunday-start weeks up to `now` (or latest session),
 * oldest to newest. Weeks with no counted marks stay `rate: null` rather than 0%.
 */
export function weeklyAttendanceTrend(rows: StudentAttendanceRow[], now: Date = new Date()): AttendanceWeek[] {
  const mandatory = rows.filter(row => row.mandatory);
  if (!mandatory.length) return [];
  const buckets = new Map<string, Omit<AttendanceWeek, "rate">>();
  let earliest = sundayOf(mandatory[0].session_started_at);
  let latest = earliest;
  for (const row of mandatory) {
    const week = sundayOf(row.session_started_at);
    if (week < earliest) earliest = week;
    if (week > latest) latest = week;
    let bucket = buckets.get(week);
    if (!bucket) {
      bucket = { week, sessions: 0, attended: 0, counted: 0, present: 0, late: 0, absent: 0, excused: 0 };
      buckets.set(week, bucket);
    }
    bucket.sessions += 1;
    if (row.status === "present") { bucket.present += 1; bucket.attended += 1; bucket.counted += 1; }
    else if (row.status === "late") { bucket.late += 1; bucket.attended += 1; bucket.counted += 1; }
    else if (row.status === "absent") { bucket.absent += 1; bucket.counted += 1; }
    else if (row.status === "excused") { bucket.excused += 1; }
  }
  const currentWeek = sundayOf(now.toISOString());
  if (currentWeek > latest) latest = currentWeek;
  // Cap continuous padding at 52 weeks to keep abnormal historical dates bounded.
  const minStart = addDays(latest, -7 * 51);
  if (earliest < minStart) earliest = minStart;
  const weeks: AttendanceWeek[] = [];
  for (let cursor = earliest; cursor <= latest; cursor = addDays(cursor, 7)) {
    const entry = buckets.get(cursor);
    if (entry) {
      weeks.push({ ...entry, rate: entry.counted ? Math.round((entry.attended / entry.counted) * 100) : null });
    } else {
      weeks.push({ week: cursor, sessions: 0, attended: 0, counted: 0, present: 0, late: 0, absent: 0, excused: 0, rate: null });
    }
  }
  return weeks;
}

/** Mandatory rate over a slice of weeks; null when nothing was counted. */
export function attendanceWindowRate(weeks: Pick<AttendanceWeek, "attended" | "counted">[]): number | null {
  const counted = weeks.reduce((sum, week) => sum + week.counted, 0);
  return counted ? Math.round(weeks.reduce((sum, week) => sum + week.attended, 0) / counted * 100) : null;
}

export type LearningSnapshot = {
  total: number;
  completed: number;
  started: number;
  loaded: number;
  access: { active: number; expired: number; locked: number; revoked: number };
  items: { completed: number; total: number };
  watch: { watchedSeconds: number; durationSeconds: number; trackedVideos: number };
  expiredUnfinished: StudentUnit[];
  /** Chronological unit completion percentages (oldest to newest within the loaded page) for sparklines. */
  unitSeries: (number | null)[];
};

/** Derives per-unit access counts and tracked item totals strictly from the loaded units page. */
export function learningSnapshot(data: StudentLearningData): LearningSnapshot {
  const access = { active: 0, expired: 0, locked: 0, revoked: 0 };
  let itemsCompleted = 0;
  let itemsTotal = 0;
  let watchedSeconds = 0;
  let durationSeconds = 0;
  let trackedVideos = 0;
  const expiredUnfinished: StudentUnit[] = [];

  for (const unit of data.units) {
    access[unit.access.status] += 1;
    itemsCompleted += unit.progress.completed;
    itemsTotal += unit.progress.total;
    if (unit.access.status === "expired" && unit.progress.total > unit.progress.completed) {
      expiredUnfinished.push(unit);
    }
    for (const item of unit.progress.items) {
      if (item.durationSeconds && item.durationSeconds > 0) {
        trackedVideos += 1;
        durationSeconds += item.durationSeconds;
        watchedSeconds += Math.min(item.watchedSeconds ?? 0, item.durationSeconds);
      } else if (item.watchedSeconds && item.watchedSeconds > 0) {
        watchedSeconds += item.watchedSeconds;
      }
    }
  }

  const unitSeries = [...data.units]
    .reverse()
    .map(unit => (unit.progress.total > 0 ? Math.round((unit.progress.completed / unit.progress.total) * 100) : null));

  return {
    total: data.total,
    completed: data.completed,
    started: data.started,
    loaded: data.units.length,
    access,
    items: { completed: itemsCompleted, total: itemsTotal },
    watch: { watchedSeconds, durationSeconds, trackedVideos },
    expiredUnfinished,
    unitSeries,
  };
}

export { DAY_MS };
