import type { AttendanceDetail, AttendanceRow, AttendanceService, AttendanceStatus, RelatedClass } from "../api/attendance.ts";
import { PREVIEW_ACADEMY_ID, PREVIEW_OTHER_ID } from "./previewStudentHome.ts";
import { PREVIEW_HOME, PREVIEW_LESSONS } from "./samples.ts";

const uuid = (suffix: string) => `00000000-0000-4000-8000-${suffix.padStart(12, "0")}`;
const ORIGINAL = uuid("d08");
const REPLACEMENT = uuid("d11");
const LESSON = { id: uuid("120"), title: PREVIEW_HOME.lesson, unitId: uuid("101") };
const WRITING_LESSON = { id: uuid("115"), title: PREVIEW_LESSONS.titles.notes, unitId: null };

const sample: readonly (readonly [string, string, AttendanceStatus, number, boolean?])[] = [
  ["d01", "Preview introductory mechanics", "present", 26],
  ["d02", "Vector diagrams", "present", 24],
  ["d03", "Reading arguments", "present", 22, true],
  ["d04", "Momentum", "late", 20],
  ["d05", "Energy", "present", 18],
  ["d06", "Hooke’s law", "present", 16],
  ["d07", "Close reading", "excused", 14, true],
  ["d08", "Essay planning", "absent", 7, true],
  ["d10", "Wave properties", "present", 6],
  ["d12", "Circular motion", "present", 4],
  ["d11", "Essay workshop", "present", 3, true],
  ["d13", "Persuasive writing", "late", 2, true],
  ["d14", "Forces and friction", "present", 0],
  ["d15", "Analyzing sources", "excused", 55, true],
  ["d16", "Introduction to motion", "present", 103],
];

/** Local-only prototype data. The live client always asks the server for official counts and links. */
export function createPreviewAttendance(): AttendanceService {
  const at = (days: number, atlas = false) => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - days);
    date.setUTCHours(atlas ? 16 : 14, atlas ? 0 : 30, 0, 0);
    return date.toISOString();
  };
  const rows = sample.map(([suffix, title, status, days, atlas]): AttendanceRow => ({
    academyId: atlas ? PREVIEW_OTHER_ID : PREVIEW_ACADEMY_ID,
    sessionId: uuid(suffix), title, status, startsAt: at(days, atlas), expected: true,
    mandatory: true,
    replacementFor: uuid(suffix) === REPLACEMENT ? [at(7, true)] : [],
    madeUp: uuid(suffix) === ORIGINAL,
  })).sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));

  return {
    async history({ scope, signal, academyId, period }) {
      if (!scope.isActive || signal?.aborted) return { ok: false, error: "cancelled" };
      const cutoff = period === "academic_year" ? 0 : Date.now() - (period === "30_days" ? 30 : 90) * 86_400_000;
      const items = rows.filter((row) => (!academyId || row.academyId === academyId) && Date.parse(row.startsAt) >= cutoff);
      const counts = { present: 0, late: 0, absent: 0, excused: 0 };
      for (const row of items) counts[row.status]++;
      const expected = items.filter((row) => row.mandatory && row.status !== "excused");
      const attended = expected.filter((row) => row.status === "present" || row.status === "late").length;
      return { ok: true, value: { items, summary: { counts, attended, expected: expected.length, rate: expected.length ? Math.round(100 * attended / expected.length) : null } } };
    },
    async detail({ scope, signal, academyId, sessionId, scheduleId, startsAt }) {
      if (!scope.isActive || signal?.aborted) return { ok: false, error: "cancelled" };
      if (academyId === PREVIEW_ACADEMY_ID && sessionId === null && scheduleId === uuid("c1")) {
        const plannedStart = startsAt ?? new Date(Date.now() + 150 * 60_000).toISOString();
        return { ok: true, value: {
          academyId, sessionId, scheduleId, title: PREVIEW_HOME.classTitle, startsAt: plannedStart,
          endsAt: new Date(Date.parse(plannedStart) + 90 * 60_000).toISOString(), location: PREVIEW_HOME.room, state: "planned",
          mandatory: true, status: null, related: [], materials: [],
        } };
      }
      const row = rows.find((row) => row.sessionId === sessionId && row.academyId === academyId);
      if (!row || scheduleId) return { ok: false, error: "not_found" };
      const other = rows.find((candidate) => candidate.sessionId === (sessionId === ORIGINAL ? REPLACEMENT : ORIGINAL));
      const related: RelatedClass[] = other && (sessionId === ORIGINAL || sessionId === REPLACEMENT) ? [{
        sessionId: other.sessionId, title: other.title, startsAt: other.startsAt, status: other.status,
        relationship: sessionId === ORIGINAL ? "replacement" : "original",
      }] : [];
      const materials: AttendanceDetail["materials"] = sessionId === ORIGINAL ? [
        { title: "Writing a thesis", madeUp: true, lesson: null },
        { title: "Organizing evidence", madeUp: true, lesson: WRITING_LESSON },
        { title: "Counterarguments", madeUp: false, lesson: null },
      ] : sessionId === REPLACEMENT ? [
        { title: "Writing a thesis", madeUp: false, lesson: null },
        { title: "Organizing evidence", madeUp: false, lesson: WRITING_LESSON },
      ] : academyId === PREVIEW_ACADEMY_ID ? [{ title: LESSON.title, madeUp: false, lesson: LESSON }] : [];
      return { ok: true, value: { ...row, scheduleId: null, state: "ended", endsAt: null, location: null, related, materials } };
    },
  };
}
