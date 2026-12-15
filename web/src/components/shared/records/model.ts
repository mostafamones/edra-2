import {
  AssignmentsIcon, Book02Icon, Calendar03Icon, CalendarCheckIn01Icon, ChartBarLineIcon, FileValidationIcon, Note01Icon, UnavailableIcon,
  UserGroupIcon, UserIcon,
} from "@hugeicons/core-free-icons";
import { z } from "zod";
import type { SheetRequest } from "@/components/shared/sheet-stack";
import { formatAcademyDateTime } from "@/lib/academy-time";

/**
 * Academy record references shared by concerns and announcements: what each kind is called, its icon, and where it
 * opens. Records always arrive resolved for the reader by the database; a null label means unavailable (removed or no
 * longer readable), and then nothing else about it is shown or opened.
 */

/** Every stored kind. Retired kinds (`submission`, `result`) may still occur in historical concern messages. */
export const RECORD_KINDS = ["student", "group", "session", "schedule", "assignment", "exam", "submission", "result", "content_lesson"] as const;
export const recordKindSchema = z.enum(RECORD_KINDS);
export type RecordKind = z.infer<typeof recordKindSchema>;

/**
 * A record resolved for the reader at read time. `destination` is what its sheet/page opens; `assessment` names the
 * assessment type of assignments, exams, submissions and results; `student` is the annual record of a submission or
 * result. `pending` (announcements) marks a lesson or assessment students cannot see yet.
 */
export const recordLinkSchema = z.object({
  kind: recordKindSchema, id: z.string(), label: z.string().nullable(),
  level: z.string().nullish(), artwork: z.string().nullish(), artworkColor: z.string().nullish(),
  groupName: z.string().nullish(), archived: z.boolean().optional(),
  info: z.string().nullish(), at: z.string().nullish(), destination: z.string().nullish(),
  assessment: z.enum(["assignment", "exam"]).nullish(), student: z.string().nullish(),
  pending: z.boolean().optional(),
});
export type RecordLink = z.infer<typeof recordLinkSchema>;
/** A page of record search results. */
export type RecordPage = { items: RecordLink[]; hasMore: boolean };

export const RECORD_KIND_LABELS: Record<RecordKind, string> = {
  student: "Student", group: "Group", session: "Session", schedule: "Schedule", assignment: "Assignment", exam: "Exam",
  submission: "Submission", result: "Result", content_lesson: "Lesson",
};

export const RECORD_KIND_ICONS = {
  student: UserIcon, group: UserGroupIcon, session: CalendarCheckIn01Icon, schedule: Calendar03Icon, assignment: AssignmentsIcon,
  exam: Note01Icon, submission: FileValidationIcon, result: ChartBarLineIcon, content_lesson: Book02Icon,
} as const;
export const UNAVAILABLE_RECORD_ICON = UnavailableIcon;

export const recordKey = (record: { kind: string; id: string }) => `${record.kind}:${record.id.toLowerCase()}`;
export function addRecord<T extends { kind: string; id: string }>(current: T[], record: T, limit: number) {
  if (current.length >= limit || current.some(item => recordKey(item) === recordKey(record))) return current;
  return [...current, record];
}
export const recordAvailable = (record: RecordLink) => record.label !== null;

export function recordSubtitle(record: RecordLink) {
  if (!recordAvailable(record)) return null;
  if (record.kind === "exam" || record.kind === "assignment") {
    return record.level ?? record.info ?? RECORD_KIND_LABELS[record.kind];
  }
  return record.level;
}

/** "Session · 12 Dec 2026, 16:30": the kind, its context and time. Empty for an unavailable record. */
export function recordFacts(record: RecordLink) {
  if (!recordAvailable(record)) return "";
  if ((record.kind === "exam" || record.kind === "assignment") && !record.level && !record.info) return RECORD_KIND_LABELS[record.kind];
  return [RECORD_KIND_LABELS[record.kind], record.info, record.at ? formatAcademyDateTime(record.at) : null].filter(Boolean).join(" · ");
}

/** The record's page (academy-relative) and, where one exists, its compact sheet. Null when unavailable. */
export function recordTarget(record: RecordLink): { path: string; sheet?: SheetRequest } | null {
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
