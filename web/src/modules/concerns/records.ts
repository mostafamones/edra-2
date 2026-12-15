import {
  AssignmentsIcon, Book02Icon, Calendar03Icon, CalendarCheckIn01Icon, ChartBarLineIcon, FileValidationIcon, Note01Icon, UnavailableIcon,
  UserGroupIcon, UserIcon,
} from "@hugeicons/core-free-icons";
import type { SheetRequest } from "@/components/shared/sheet-stack";
import { formatAcademyDateTime } from "@/lib/academy-time";
import { concernLinkKindSchema, type ConcernLink, type ConcernLinkKind, type ConcernRecordRef } from "./validation";

/**
 * Concern record references: what each kind is called, its icon, and where it opens. Records always arrive resolved
 * for the reader by the database; a null label means unavailable (removed or no longer readable), and then nothing
 * else about it is shown or opened.
 */

export const RECORD_KIND_LABELS: Record<ConcernLinkKind, string> = {
  student: "Student", group: "Group", session: "Session", schedule: "Schedule", assignment: "Assignment", exam: "Exam",
  submission: "Submission", result: "Result", content_lesson: "Lesson",
};

export const RECORD_KIND_ICONS = {
  student: UserIcon, group: UserGroupIcon, session: CalendarCheckIn01Icon, schedule: Calendar03Icon, assignment: AssignmentsIcon,
  exam: Note01Icon, submission: FileValidationIcon, result: ChartBarLineIcon, content_lesson: Book02Icon,
} as const;
export const UNAVAILABLE_RECORD_ICON = UnavailableIcon;

export const recordKey = (record: { kind: string; id: string }) => `${record.kind}:${record.id.toLowerCase()}`;
export const recordRef = (record: ConcernLink): ConcernRecordRef => ({ kind: concernLinkKindSchema.parse(record.kind), id: record.id });
export function addRecord(current: ConcernLink[], record: ConcernLink, limit: number) {
  if (current.length >= limit || current.some(item => recordKey(item) === recordKey(record))) return current;
  return [...current, record];
}
export const recordAvailable = (record: ConcernLink) => record.label !== null;

export function recordSubtitle(record: ConcernLink) {
  if (!recordAvailable(record)) return null;
  if (record.kind === "exam" || record.kind === "assignment") {
    return record.level ?? record.info ?? RECORD_KIND_LABELS[record.kind];
  }
  return record.level;
}

/** "Session · 12 Dec 2026, 16:30": the kind, its context and time. Empty for an unavailable record. */
export function recordFacts(record: ConcernLink) {
  if (!recordAvailable(record)) return "";
  if ((record.kind === "exam" || record.kind === "assignment") && !record.level && !record.info) return RECORD_KIND_LABELS[record.kind];
  return [RECORD_KIND_LABELS[record.kind], record.info, record.at ? formatAcademyDateTime(record.at) : null].filter(Boolean).join(" · ");
}

/** The record's page (academy-relative) and, where one exists, its compact sheet. Null when unavailable. */
export function recordTarget(record: ConcernLink): { path: string; sheet?: SheetRequest } | null {
  if (!recordAvailable(record) || !record.destination) return null;
  const id = record.destination;
  switch (record.kind) {
    case "student": return { path: `/students/${id}`, sheet: { kind: "student", recordId: id } };
    case "group": return { path: `/students?group=${id}` };
    case "session": return { path: `/attendance/${id}`, sheet: { kind: "session", sessionId: id } };
    case "schedule": return { path: `/schedules/${id}` };
    case "content_lesson": return { path: `/content/${id}`, sheet: { kind: "lesson", lessonId: id } };
    case "assignment": case "exam": case "submission": case "result": {
      const type = record.assessment ?? (record.kind === "exam" ? "exam" : "assignment");
      return { path: `/${type}s/${id}`, sheet: { kind: "assessment", type, id } };
    }
  }
}
