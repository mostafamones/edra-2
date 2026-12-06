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
export function sundayOf(iso: string): string {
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
};

/** Only announced snapshots of one assessment type can enter the chart. */
export function announcedResults(items: StudentResult[], kind: string) {
  return items.flatMap(item => {
    const result = item.publication;
    if (item.kind !== kind || !result) return [];
    const total = Number(result.total);
    const maximum = Number(result.max_score);
    const timestamp = Date.parse(result.published_at);
    if (!result.total.trim() || !Number.isFinite(total) || !Number.isFinite(maximum) || maximum <= 0 || !Number.isFinite(timestamp)) return [];
    return [{ id: item.id, title: item.title, at: result.published_at, timestamp, percent: total / maximum * 100, score: formatScore(result.total) + " / " + formatScore(result.max_score!) }];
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

/**
 * Average announced percentage per Sunday-start academy week across every assessment type, oldest to newest.
 * Weeks between results stay `average: null` so the chart shows a gap rather than 0%.
 */
export function weeklyResultAverage(items: StudentResult[], now: Date = new Date()) {
  const points = items.flatMap(item => {
    const result = item.publication;
    const total = Number(result?.total), maximum = Number(result?.max_score), timestamp = Date.parse(result?.published_at ?? "");
    if (!result || !result.total.trim() || !Number.isFinite(total) || !Number.isFinite(maximum) || maximum <= 0 || !Number.isFinite(timestamp)) return [];
    return [{ week: sundayOf(result.published_at), percent: total / maximum * 100 }];
  });
  if (!points.length) return [];
  const sums = new Map<string, { sum: number; count: number }>();
  for (const point of points) {
    const entry = sums.get(point.week) ?? { sum: 0, count: 0 };
    sums.set(point.week, { sum: entry.sum + point.percent, count: entry.count + 1 });
  }
  const weeks = [...sums.keys()].sort();
  const current = sundayOf(now.toISOString());
  const last = current > weeks.at(-1)! ? current : weeks.at(-1)!;
  // Cap at a year, like the attendance trend.
  let cursor = weeks[0] < addDays(last, -7 * 51) ? addDays(last, -7 * 51) : weeks[0];
  const out: { week: string; average: number | null; count: number }[] = [];
  for (; cursor <= last; cursor = addDays(cursor, 7)) {
    const entry = sums.get(cursor);
    out.push({ week: cursor, average: entry ? Math.round(entry.sum / entry.count) : null, count: entry?.count ?? 0 });
  }
  return out;
}
