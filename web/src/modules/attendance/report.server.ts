import "@tanstack/react-start/server-only";

import { ACADEMY_TIME_ZONE, academyDateTime } from "@/lib/academy-time";
import type { Authority } from "@/lib/supabase/authority";
import { fetchAllPages } from "@/lib/supabase/paginate";
import { listSessionHistory, type SessionHistoryQuery } from "@/modules/sessions/server";
import type { PastSession } from "@/modules/sessions/types";
import type { AttendanceStatus, ReadResult } from "./types";

type Counts = Record<AttendanceStatus, number>;
type SessionKind = "mandatory" | "optional" | "all";
type CountedEntry = { session_id: string | null; status: AttendanceStatus | null };
type StudentEntry = CountedEntry & { annual_student_record_id: string | null };
type AttendancePage<Entry> = {
  sessions: PastSession[];
  entries: Entry[];
  coverage: { completed_sessions_read: number; included_sessions: number; next_cursor: string | null };
};

const empty = (): Counts => ({ present: 0, late: 0, absent: 0, excused: 0, unknown: 0 });

function totals(counts: Counts) {
  const attended = counts.present + counts.late;
  const rateDenominator = attended + counts.absent;
  return {
    ...counts, attended, published_entries: rateDenominator + counts.excused + counts.unknown,
    rate_denominator: rateDenominator,
    attendance_rate_percent: rateDenominator ? Math.round(attended * 10000 / rateDenominator) / 100 : null,
  };
}

/** Use the same history permissions and cursor order as the staff session API. */
async function publishedAttendance<Columns extends "session_id,status" | "session_id,status,annual_student_record_id">(
  academyId: string, filters: SessionHistoryQuery, authority: Authority, kind: SessionKind, columns: Columns,
): Promise<ReadResult<AttendancePage<Columns extends "session_id,status" ? CountedEntry : StudentEntry>>> {
  const history = await listSessionHistory({ ...filters, academyId, archive: "active" }, authority);
  if (!history.ok) return history;
  const sessions = history.data.sessions.filter(session => kind === "all" || session.mandatory === (kind === "mandatory"));
  type Entry = Columns extends "session_id,status" ? CountedEntry : StudentEntry;
  try {
    const entries = sessions.length ? await fetchAllPages<Entry>((from, to) => authority.db.from("counted_attendance")
      .select(columns).eq("academy_id", academyId)
      .in("session_id", sessions.map(session => session.id))
      .order("session_id").order("annual_student_record_id").range(from, to).overrideTypes<Entry[], { merge: false }>()) : [];
    return { ok: true, data: {
      sessions, entries,
      coverage: { completed_sessions_read: history.data.sessions.length, included_sessions: sessions.length, next_cursor: history.data.nextCursor },
    } };
  } catch {
    return { ok: false, status: 500 };
  }
}

function coverage(page: AttendancePage<CountedEntry>, recordedSessions: number, entryCount: number) {
  const roster = page.sessions.reduce((total, session) => total + session.rosterCount, 0);
  return {
    ...page.coverage, sessions_with_published_entries: recordedSessions,
    roster_entries: roster, roster_entries_without_published_value: Math.max(0, roster - entryCount),
  };
}

function weekStart(day: string) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
}

export async function analyzeAttendance(academyId: string, filters: SessionHistoryQuery, authority: Authority, kind: SessionKind, includeSessions: boolean) {
  const result = await publishedAttendance(academyId, filters, authority, kind, "session_id,status");
  if (!result.ok) return result;
  const { sessions, entries } = result.data;
  const bySession = new Map(sessions.map(session => [session.id, empty()]));
  const byClass = new Map<string, { counts: Counts; sessions: number; label: string }>();
  const byWeek = new Map<string, { counts: Counts; sessions: number }>();
  const overall = empty();
  for (const entry of entries) {
    if (!entry.session_id || !entry.status) continue;
    const counts = bySession.get(entry.session_id);
    if (counts) counts[entry.status]++;
  }
  const rows = sessions.map(session => {
    const date = academyDateTime(session.startedAt).date;
    const week = weekStart(date);
    const classId = session.groupId ?? session.scheduleId;
    const group = byClass.get(classId) ?? { counts: empty(), sessions: 0, label: session.groupName ?? session.scheduleTitle };
    const period = byWeek.get(week) ?? { counts: empty(), sessions: 0 };
    byClass.set(classId, group);
    byWeek.set(week, period);
    group.sessions++;
    period.sessions++;
    const counts = bySession.get(session.id)!;
    for (const status of Object.keys(counts) as AttendanceStatus[]) {
      overall[status] += counts[status];
      group.counts[status] += counts[status];
      period.counts[status] += counts[status];
    }
    return { session_id: session.id, title: session.scheduleTitle, date, mandatory: session.mandatory, roster_count: session.rosterCount, ...totals(counts) };
  });
  const combined = totals(overall);
  return { ok: true, data: {
    time_zone: ACADEMY_TIME_ZONE, session_kind: kind, source: "latest_published_attendance",
    coverage: coverage(result.data, rows.filter(row => row.published_entries > 0).length, combined.published_entries),
    overall: combined,
    by_class: Array.from(byClass, ([class_id, { label, sessions, counts }]) => ({ class_id, label, sessions, ...totals(counts) })),
    by_week: Array.from(byWeek, ([week_start, { sessions, counts }]) => ({ week_start, sessions, ...totals(counts) })),
    ...(includeSessions ? { sessions: rows } : {}),
  } } as const;
}

export async function listAttendanceFollowUp(academyId: string, filters: SessionHistoryQuery, authority: Authority, minimumAbsences: number, limit: number) {
  const result = await publishedAttendance(academyId, filters, authority, "mandatory", "session_id,status,annual_student_record_id");
  if (!result.ok) return result;
  const sessions = new Map(result.data.sessions.map(session => [session.id, session]));
  const recordedSessions = new Set<string>();
  const byStudent = new Map<string, { academic_year_id: string; counts: Counts }>();
  let entryCount = 0;
  for (const entry of result.data.entries) {
    if (!entry.session_id || !entry.status || !entry.annual_student_record_id) continue;
    const session = sessions.get(entry.session_id);
    if (!session) continue;
    recordedSessions.add(session.id);
    entryCount++;
    const student = byStudent.get(entry.annual_student_record_id) ?? { academic_year_id: session.academicYearId, counts: empty() };
    student.counts[entry.status]++;
    byStudent.set(entry.annual_student_record_id, student);
  }
  const matches = Array.from(byStudent, ([student_record_id, { academic_year_id, counts }]) => ({
    student_record_id, academic_year_id, ...totals(counts),
  })).filter(student => student.absent >= minimumAbsences)
    .sort((a, b) => b.absent - a.absent || a.student_record_id.localeCompare(b.student_record_id));
  return { ok: true, data: {
    source: "latest_published_mandatory_attendance",
    coverage: coverage(result.data, recordedSessions.size, entryCount),
    minimum_absences: minimumAbsences, matched_students: matches.length,
    students: matches.slice(0, limit),
  } } as const;
}
