import { academyDateTime } from "@/lib/academy-time";
import { formatScore } from "@/lib/score";

/** The attendance fields the trend reads; staff and student rows both map onto it. */
export type TrendAttendanceRow = { mandatory: boolean; status: string; session_started_at: string };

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
export function weeklyAttendanceTrend<Row extends TrendAttendanceRow>(rows: Row[], now: Date = new Date()): AttendanceWeek[] {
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


export type StudentResult = {
  id: string;
  title: string;
  kind: string;
  publication: { total: string; max_score?: string; published_at: string } | null;
  /** Shown beside the result when the list spans academies. */
  academy?: string;
};

/** Only announced snapshots of one assessment type, or of every type with `"all"`, can enter the chart. */
export function announcedResults(items: StudentResult[], kind: string) {
  return items.flatMap(item => {
    const result = item.publication;
    if ((kind !== "all" && item.kind !== kind) || !result) return [];
    const total = Number(result.total);
    const maximum = Number(result.max_score);
    const timestamp = Date.parse(result.published_at);
    if (!result.total.trim() || !Number.isFinite(total) || !Number.isFinite(maximum) || maximum <= 0 || !Number.isFinite(timestamp)) return [];
    return [{ id: item.id, kind: item.kind, title: item.title, academy: item.academy, at: result.published_at, timestamp, percent: total / maximum * 100, score: formatScore(result.total) + " / " + formatScore(result.max_score!) }];
  }).sort((a, b) => a.timestamp - b.timestamp).slice(-8);
}

/** A bounded, compatible series; private and missing marks never enter it. */
export function assessmentSnapshot(items: StudentResult[], kind: string) {
  const points = announcedResults(items, kind).slice(-4);
  return { points, latest: points.at(-1), previous: points.at(-2) };
}

/** Announced trend stats for a single compatible assessment type (up to 8 announced results). */
export function assessmentTrend(items: StudentResult[], kind: string) {
  const points = announcedResults(items, kind);
  const latest = points.at(-1);
  const previous = points.at(-2);
  const average = points.length
    ? Math.round(points.reduce((sum, point) => sum + point.percent, 0) / points.length)
    : null;
  const delta = latest && previous ? Math.round(latest.percent) - Math.round(previous.percent) : null;
  const below = points.filter(point => point.percent < 50).length;
  return { points, latest, previous, average, delta, below };
}
