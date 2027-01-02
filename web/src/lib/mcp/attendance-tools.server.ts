import "@tanstack/react-start/server-only";
import { z } from "zod";
import { changeAttendance, checkIn, getAttendance, markUnrecordedAbsent, publishAttendance } from "@/modules/attendance/data";
import { listLiveSessions, listSessionHistory } from "@/modules/sessions/data";
import { academyId, audit, check, lowRisk, prepares, unwrap, type Executor, type ToolKit } from "./toolkit.server";

/** Sessions and attendance. Recording is a staff draft; publishing reaches students and parents and needs confirmation. */

const sessionId = z.guid().describe("Session id from list_sessions.");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const attendanceExecutors: Record<string, Executor> = {
  "attendance.publish": async (context, academy, input: { sessionId: string; expectedRevision: number; idempotencyKey: string }) => {
    const result = check(await publishAttendance({ academyId: academy, ...input }, context.authority));
    audit(context, academy, "attendance.publish", input.sessionId);
    return { sessionId: input.sessionId, outcome: result.outcome, revision: result.revision, students: result.itemCount };
  },
  "attendance.mark_remaining_absent": async (context, academy, input: { sessionId: string; expectedRevision: number; idempotencyKey: string }) => {
    const result = check(await markUnrecordedAbsent({ academyId: academy, ...input }, context.authority));
    audit(context, academy, "attendance.mark_remaining_absent", input.sessionId);
    // "stale": someone recorded attendance after the preview; nothing changed.
    return { sessionId: input.sessionId, outcome: result.outcome, changed: result.changed, revision: result.revision };
  },
};

export function registerAttendanceTools({ server, context, respond, read, write, academy }: ToolKit) {
  const { authority } = context;

  server.registerTool("list_sessions", {
    title: "List sessions", description: "List live sessions, or past sessions filtered by title and date range (academy dates), newest first. Pass nextCursor to continue.",
    inputSchema: z.strictObject({
      academyId, when: z.enum(["live", "past"]).default("live"), search: z.string().trim().max(100).optional(),
      from: date.optional(), to: date.optional(), cursor: z.string().max(500).optional(), limit: z.number().int().min(1).max(50).default(20),
    }), ...read,
  }, ({ academyId: id, when, search, from, to, cursor, limit }) => respond(async () => {
    const query = { academyId: academy(id), cursor: cursor ?? null, limit };
    return when === "live"
      ? unwrap(await listLiveSessions(query, authority))
      : unwrap(await listSessionHistory({ ...query, search: search ?? null, from: from ?? null, to: to ?? null }, authority));
  }));

  server.registerTool("get_session_attendance", {
    title: "Read session attendance", description: "Read a session's attendance sheet: every rostered student with status and version, counts, the revision, publication state and what you may do.",
    inputSchema: z.strictObject({ academyId, sessionId }), ...read,
  }, ({ academyId: id, sessionId: session }) => respond(async () => ({ ...unwrap(await getAttendance(academy(id), session, authority)) })));

  if (!context.canEdit) return;

  server.registerTool("check_in_student", {
    title: "Check in student", description: "Check a rostered student in to a live session by student record id or student code. lateAfterMinutes above 0 marks a check-in that many minutes after the start as late.",
    inputSchema: z.strictObject({
      academyId, sessionId, studentRecordId: z.guid().optional(), studentCode: z.string().trim().min(1).max(64).optional(),
      lateAfterMinutes: z.number().int().min(0).max(1440).optional(),
    }).refine(input => (input.studentRecordId === undefined) !== (input.studentCode === undefined), "Provide studentRecordId or studentCode."),
    ...write(lowRisk),
  }, ({ academyId: id, sessionId: session, studentRecordId, studentCode, lateAfterMinutes }) => respond(async () => {
    const target = academy(id);
    const who = studentRecordId ? { annualStudentRecordId: studentRecordId } : { studentCode: studentCode! };
    const result = check(await checkIn({ academyId: target, sessionId: session, idempotencyKey: crypto.randomUUID(), lateAfterMinutes, ...who }, authority));
    audit(context, target, "attendance.check_in", session);
    return { outcome: result.outcome, entry: result.entry, revision: result.revision, correctionPending: result.correctionPending };
  }));

  server.registerTool("set_attendance", {
    title: "Set attendance", description: "Change attendance statuses on a session's sheet, all or nothing. Pass each student's version from get_session_attendance; if any changed meanwhile, nothing is applied and the current entries come back as conflicts. Students and parents see attendance only once it is published.",
    inputSchema: z.strictObject({
      academyId, sessionId,
      changes: z.array(z.strictObject({
        studentRecordId: z.guid(), status: z.enum(["unknown", "present", "late", "absent", "excused"]), expectedVersion: z.number().int().min(0),
      })).min(1).max(100),
    }), ...write(lowRisk),
  }, ({ academyId: id, sessionId: session, changes }) => respond(async () => {
    const target = academy(id);
    const result = check(await changeAttendance({
      academyId: target, sessionId: session, idempotencyKey: crypto.randomUUID(),
      changes: changes.map(change => ({ annualStudentRecordId: change.studentRecordId, status: change.status, expectedVersion: change.expectedVersion })),
    }, authority));
    if (result.outcome === "updated") audit(context, target, "attendance.change", session);
    return result.outcome === "updated"
      ? { outcome: result.outcome, changed: result.changed, entries: result.entries, revision: result.revision }
      : { outcome: result.outcome, conflicts: result.conflicts, revision: result.revision };
  }));

  /** Reads the sheet for a preview and fixes the revision the confirmation will be checked against. */
  async function sheet(id: string | undefined, session: string) {
    return unwrap(await getAttendance(academy(id), session, authority));
  }

  server.registerTool("prepare_publish_attendance", {
    title: "Prepare to publish attendance", description: "Preview publishing a session's attendance to students and parents, with status counts. Returns a confirmationId; nothing is published until confirm_action. If attendance changes after the preview, the confirmation is rejected.",
    inputSchema: z.strictObject({ academyId, sessionId }), ...write(prepares),
  }, ({ academyId: id, sessionId: session }) => respond(async () => {
    const current = await sheet(id, session);
    return context.pending.put("attendance.publish", academy(id), {
      sessionId: session, expectedRevision: current.revision, idempotencyKey: crypto.randomUUID(),
    }, {
      action: current.publishedRevision === null ? "Publish attendance" : "Publish attendance changes",
      academy: context.academy(id).name, session: current.session.scheduleTitle, group: current.session.groupName,
      startedAt: current.session.startedAt, counts: current.counts, previouslyPublishedAt: current.lastPublishedAt,
    });
  }));

  server.registerTool("prepare_mark_remaining_absent", {
    title: "Prepare to mark remaining absent", description: "Preview marking every student still unrecorded in a session as absent. Returns a confirmationId; nothing changes until confirm_action.",
    inputSchema: z.strictObject({ academyId, sessionId }), ...write(prepares),
  }, ({ academyId: id, sessionId: session }) => respond(async () => {
    const current = await sheet(id, session);
    const unrecorded = current.entries.filter(entry => entry.status === "unknown" && !entry.archived);
    return context.pending.put("attendance.mark_remaining_absent", academy(id), {
      sessionId: session, expectedRevision: current.revision, idempotencyKey: crypto.randomUUID(),
    }, {
      action: "Mark remaining students absent", academy: context.academy(id).name, session: current.session.scheduleTitle,
      students: unrecorded.length, names: unrecorded.slice(0, 50).map(entry => entry.fullName),
    });
  }));
}
