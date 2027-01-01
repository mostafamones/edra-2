import "@tanstack/react-start/server-only";
import { z } from "zod";
import { writeNote } from "@/modules/notes/server";
import { getStudentRecord, listStudentRecords } from "@/modules/students/records/data";
import { readListParams } from "@/modules/students/records/list-params";
import { previewStudentSuspensionAs, setStudentSuspensionAs } from "@/modules/students/records/suspension-operations.server";
import { academyId, audit, lowRisk, prepares, ToolMessage, unwrap, type Executor, type StaffToolContext, type ToolKit } from "./toolkit.server";

/**
 * Students: find, read, note and suspend. Projections leave out phone numbers; the web keeps contact details. Notes shared
 * with the student or parents, and suspensions, need confirmation.
 */

const studentRecordId = z.guid().describe("Student record id from list_students or search_edra.");

type Row = {
  id: string; fullName: string; levelId: string; levelName?: string; trackName?: string | null; groupName?: string | null; primaryGroupId: string | null;
  participationType: string; archivedAt: string | null; version: number; onlineAccount: unknown; manuallySuspended: boolean;
  suspensionRevision: number; labelIds: string[]; standing: unknown;
};
const student = (row: Row) => ({
  id: row.id, fullName: row.fullName, levelId: row.levelId, level: row.levelName ?? null, track: row.trackName ?? null,
  groupId: row.primaryGroupId, group: row.groupName ?? null, participationType: row.participationType, archivedAt: row.archivedAt,
  version: row.version, onlineAccount: row.onlineAccount, manuallySuspended: row.manuallySuspended,
  suspensionRevision: row.suspensionRevision, labelIds: row.labelIds, standing: row.standing,
});

const NOTE_FAILURES: Record<string, string> = {
  forbidden: "You can’t add notes for this student.", invalid_subject: "Choose an active student in the open year.",
  invalid_note: "Check the note and try again.", note_conflict: "This note was already saved differently.",
};
async function addNote(context: StaffToolContext, academy: string, input: { id: string; studentRecordId: string; body: string; student: boolean; parent: boolean }) {
  const failure = await writeNote({ academyId: academy, id: input.id, note: {
    studentId: input.studentRecordId, sessionId: null, body: input.body, student: input.student, parent: input.parent, records: [],
  } }, context.authority);
  if (failure) throw new ToolMessage(NOTE_FAILURES[failure] ?? "Couldn’t save the note. Try again.");
  audit(context, academy, input.student || input.parent ? "note.shared" : "note.private", input.studentRecordId);
  return { noteId: input.id, studentRecordId: input.studentRecordId, sharedWithStudent: input.student, sharedWithParent: input.parent };
}

export const studentExecutors: Record<string, Executor> = {
  "note.shared": (context, academy, input: Parameters<typeof addNote>[2]) => addNote(context, academy, input),
  "student.suspension": async (context, academy, input: { records: { id: string; revision: number }[]; suspended: boolean; reason: string | null }) => {
    const outcome = unwrap(await setStudentSuspensionAs(context.authority, { academyId: academy, ...input }));
    audit(context, academy, input.suspended ? "student.suspend" : "student.unsuspend", input.records.map(record => record.id).join(","));
    return { suspended: input.suspended, changed: outcome.changed.length, unchanged: outcome.unchanged.length };
  },
};

export function registerStudentTools({ server, context, respond, read, write, academy }: ToolKit) {
  const { authority } = context;

  server.registerTool("list_students", {
    title: "List students", description: "List students in the open academic year, optionally searching names, 30 per page, without contact details.",
    inputSchema: z.strictObject({
      academyId, search: z.string().trim().max(100).optional(), status: z.enum(["active", "archived", "all"]).default("active"),
      page: z.number().int().min(1).max(10000).default(1),
    }), ...read,
  }, ({ academyId: id, search, status, page }) => respond(async () => {
    const { params } = readListParams(new URLSearchParams({ page: String(page) }), 30);
    const result = unwrap(await listStudentRecords(academy(id), { ...params, search: search ?? "", status, pageIndex: page - 1 }, authority));
    return { academicYearId: result.academicYearId, total: result.total, page, pageSize: result.pageSize, students: result.rows.map(student) };
  }));

  server.registerTool("get_student", {
    title: "Read student", description: "Read one student record: placement, participation, standing, labels, online account and suspension state, without contact details.",
    inputSchema: z.strictObject({ academyId, studentRecordId }), ...read,
  }, ({ academyId: id, studentRecordId: recordId }) => respond(async () => {
    const record = unwrap(await getStudentRecord(academy(id), recordId, authority));
    return { student: { ...student(record), academicYearId: record.academicYearId, latestSuspensionChange: record.latestSuspensionChange } };
  }));

  if (!context.canEdit) return;

  server.registerTool("add_student_note", {
    title: "Add private student note", description: "Add a staff-only academic note to a student. Students and parents don't see it. To share a note with them, use prepare_share_student_note.",
    inputSchema: z.strictObject({ academyId, studentRecordId, body: z.string().trim().min(1).max(5000) }), ...write(lowRisk),
  }, ({ academyId: id, studentRecordId: recordId, body }) => respond(() =>
    addNote(context, academy(id), { id: crypto.randomUUID(), studentRecordId: recordId, body, student: false, parent: false })));

  server.registerTool("prepare_share_student_note", {
    title: "Prepare shared student note", description: "Preview a note that the student and/or their parents will see. Returns a confirmationId; nothing is saved until confirm_action.",
    inputSchema: z.strictObject({
      academyId, studentRecordId, body: z.string().trim().min(1).max(5000), student: z.boolean(), parent: z.boolean(),
    }).refine(input => input.student || input.parent, "Share with the student, the parents, or both."), ...write(prepares),
  }, ({ academyId: id, studentRecordId: recordId, body, student: toStudent, parent }) => respond(async () => {
    const target = academy(id);
    const record = unwrap(await getStudentRecord(target, recordId, authority));
    return context.pending.put("note.shared", target, { id: crypto.randomUUID(), studentRecordId: recordId, body, student: toStudent, parent }, {
      action: "Share a note", academy: context.academy(id).name, student: record.fullName, visibleTo: [toStudent && "student", parent && "parents"].filter(Boolean), body,
    });
  }));

  server.registerTool("prepare_set_student_suspension", {
    title: "Prepare student suspension", description: "Preview suspending or restoring students' online access to this academy. Returns a confirmationId; nothing changes until confirm_action. Managers only.",
    inputSchema: z.strictObject({
      academyId, studentRecordIds: z.array(z.guid()).min(1).max(50), suspended: z.boolean(), reason: z.string().trim().max(500).optional(),
    }), ...write(prepares),
  }, ({ academyId: id, studentRecordIds, suspended, reason }) => respond(async () => {
    const target = academy(id);
    const rows = unwrap(await previewStudentSuspensionAs(authority, { academyId: target, recordIds: studentRecordIds }));
    const missing = studentRecordIds.length - rows.length;
    if (missing > 0) throw new ToolMessage(`${missing} of these students aren’t in this academy.`);
    return context.pending.put("student.suspension", target, {
      records: rows.map(row => ({ id: row.recordId, revision: row.revision })), suspended, reason: reason ?? null,
    }, {
      action: suspended ? "Suspend online access" : "Restore online access", academy: context.academy(id).name, reason: reason ?? null,
      students: rows.map(row => ({ name: row.fullName, currentlySuspended: row.suspended, connected: row.connected, archived: row.archived })),
      willChange: rows.filter(row => row.suspended !== suspended).length,
    });
  }));
}
