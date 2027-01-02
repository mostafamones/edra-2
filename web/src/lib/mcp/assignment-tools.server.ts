import "@tanstack/react-start/server-only";
import { z } from "zod";
import { getAssignment, listAssignments, listMarks, publishResults, saveMarks } from "@/modules/assignments/data";
import type { StudentWork } from "@/modules/assignments/types";
import { academyId, audit, check, lowRisk, prepares, ToolMessage, unwrap, type Executor, type ToolKit } from "./toolkit.server";

/** Assignments and marks. Marks stay staff-only until results are announced, which needs confirmation. */

const assignmentId = z.guid().describe("Assignment id from list_assignments.");
const score = z.string().regex(/^\d{1,6}(\.\d{1,2})?$/).describe("Exact decimal, e.g. \"7\" or \"7.5\".");

const work = (item: StudentWork) => ({
  studentRecordId: item.recordId, fullName: item.fullName, group: item.groupName, studentCode: item.studentCode, archived: item.archived,
  workStatus: item.workStatus, receivedAt: item.receivedAt, version: item.version, marks: item.marks, total: item.total, feedback: item.feedback,
  marking: item.marking, publicationState: item.publicationState, announcedTotal: item.publication?.total ?? null,
});

export const assignmentExecutors: Record<string, Executor> = {
  "assignment.publish_results": async (context, academy, input: { assignmentId: string; key: string; items: { recordId: string; expectedVersion: number }[] }) => {
    const result = check(await publishResults({ academyId: academy, ...input }, context.authority));
    if (result.outcome === "rejected") {
      // All or nothing: a student changed, isn't a recipient, or is incomplete. Nothing was announced.
      return { outcome: "rejected", failures: result.failures };
    }
    audit(context, academy, "assignment.publish_results", input.assignmentId);
    const counts = { published: 0, corrected: 0, unchanged: 0 };
    for (const item of result.results) counts[item.outcome] += 1;
    return { outcome: "published", assignmentId: input.assignmentId, ...counts };
  },
};

export function registerAssignmentTools({ server, context, respond, read, write, academy }: ToolKit) {
  const { authority } = context;

  server.registerTool("list_assignments", {
    title: "List assignments", description: "List the academy's assignments, newest first, optionally by state (archived ones only when asked).",
    inputSchema: z.strictObject({
      academyId, state: z.enum(["active", "closed", "archived"]).optional(),
      limit: z.number().int().min(1).max(50).default(20), offset: z.number().int().min(0).max(100000).default(0),
    }), ...read,
  }, ({ academyId: id, state, limit, offset }) => respond(async () => ({ ...unwrap(await listAssignments({ academyId: academy(id), state: state ?? null, limit, offset }, authority)), limit, offset })));

  server.registerTool("get_assignment", {
    title: "Read assignment", description: "Read an assignment: instructions, due date, state, version, maximum score and its parts (part ids are needed to save marks).",
    inputSchema: z.strictObject({ academyId, assignmentId }), ...read,
  }, ({ academyId: id, assignmentId: assignment }) => respond(async () => {
    const item = unwrap(await getAssignment(academy(id), assignment, authority));
    return { assignment: {
      id: item.id, title: item.title, instructions: item.instructions, dueAt: item.dueAt, state: item.state, version: item.version,
      maxScore: item.maxScore, audience: item.audience, parts: item.parts.map(part => ({ id: part.id, position: part.position, title: part.title, maxScore: part.maxScore, kind: part.kind })),
    } };
  }));

  server.registerTool("list_assignment_students", {
    title: "List assignment students", description: "List an assignment's students with work status, marks, totals, version and announcement state. Filter or search by name or code prefix.",
    inputSchema: z.strictObject({
      academyId, assignmentId, filter: z.enum(["all", "not_received", "needs_marking", "marked", "unpublished"]).default("all"),
      search: z.string().trim().max(100).optional(), limit: z.number().int().min(1).max(100).default(50), offset: z.number().int().min(0).default(0),
    }), ...read,
  }, ({ academyId: id, assignmentId: assignment, filter, search, limit, offset }) => respond(async () => {
    const page = unwrap(await listMarks({ academyId: academy(id), assignmentId: assignment, filter, search: search ?? null, limit, offset }, authority));
    return { total: page.total, limit, offset, students: page.students.map(work) };
  }));

  if (!context.canEdit) return;

  server.registerTool("save_student_marks", {
    title: "Save student marks", description: "Save one student's part marks and/or feedback for an assignment, against the student's version from list_assignment_students. Marks stay staff-only until results are announced. A stale version saves nothing and returns the current row.",
    inputSchema: z.strictObject({
      academyId, assignmentId, studentRecordId: z.guid(), expectedVersion: z.number().int().min(1),
      marks: z.array(z.strictObject({
        partId: z.guid(), score: score.nullable().describe("Null clears the mark."), excusedReason: z.string().trim().min(1).max(500).optional(),
      })).max(50).default([]),
      feedback: z.string().max(5000).optional(),
    }).refine(input => input.marks.length > 0 || input.feedback !== undefined, "Provide marks or feedback."), ...write(lowRisk),
  }, ({ academyId: id, assignmentId: assignment, studentRecordId, expectedVersion, marks, feedback }) => respond(async () => {
    const target = academy(id);
    const result = check(await saveMarks({
      academyId: target, assignmentId: assignment, recordId: studentRecordId, code: null, expectedVersion, marks, feedback, key: crypto.randomUUID(),
    }, authority));
    if (result.outcome === "saved") audit(context, target, "assignment.marks", assignment);
    return { outcome: result.outcome, student: work(result.student) };
  }));

  server.registerTool("prepare_publish_assignment_results", {
    title: "Prepare to announce results", description: "Preview announcing assignment results to students and parents: every student whose result isn't announced or changed since, or only the listed students. Returns a confirmationId; nothing is announced until confirm_action.",
    inputSchema: z.strictObject({ academyId, assignmentId, studentRecordIds: z.array(z.guid()).min(1).max(500).optional() }), ...write(prepares),
  }, ({ academyId: id, assignmentId: assignment, studentRecordIds }) => respond(async () => {
    const target = academy(id);
    const [item, page] = await Promise.all([
      getAssignment(target, assignment, authority).then(unwrap),
      listMarks({ academyId: target, assignmentId: assignment, filter: "unpublished", limit: 1000, offset: 0, search: null }, authority).then(unwrap),
    ]);
    const wanted = studentRecordIds && new Set(studentRecordIds.map(value => value.toLowerCase()));
    const students = page.students.filter(student => !wanted || wanted.has(student.recordId.toLowerCase()));
    if (wanted && students.length < wanted.size) throw new ToolMessage("Some of these students have no result waiting to be announced.");
    if (!students.length) throw new ToolMessage("No results are waiting to be announced.");
    return context.pending.put("assignment.publish_results", target, {
      assignmentId: assignment, key: crypto.randomUUID(), items: students.map(student => ({ recordId: student.recordId, expectedVersion: student.version })),
    }, {
      action: "Announce assignment results", academy: context.academy(id).name, assignment: item.title, maxScore: item.maxScore,
      students: students.length,
      results: students.slice(0, 100).map(student => ({ name: student.fullName, total: student.total, workStatus: student.workStatus, previouslyAnnounced: student.publication?.total ?? null })),
    });
  }));
}
