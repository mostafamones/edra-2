import "@tanstack/react-start/server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  cancelSchedule, getAnnouncement, listAnnouncements, previewAudience, saveAnnouncement, searchAudience,
} from "@/modules/announcements/server";
import { nextCursor } from "@/modules/announcements/validation";
import {
  cancelLessonPublicationAs as cancelLessonPublication, loadLessonPublicationAs as loadLessonPublication,
  scheduleLessonPublicationAs as scheduleLessonPublication,
} from "@/modules/content/publication.server";
import { getMcpLesson } from "@/modules/content/mcp.server";
import { assignmentExecutors, registerAssignmentTools } from "./assignment-tools.server";
import { attendanceExecutors, registerAttendanceTools } from "./attendance-tools.server";
import { registerConcernTools } from "./concern-tools.server";
import { examExecutors, registerExamTools } from "./exam-tools.server";
import { registerGroupTools } from "./group-tools.server";
import { registerReportTools, reportExecutors } from "./report-tools.server";
import { registerSessionTools, sessionExecutors } from "./session-tools.server";
import { registerStudentTools, studentExecutors } from "./student-tools.server";
import {
  academyId, audit, confirms, lowRisk, prepares, readOnly, ToolMessage, unwrap, version,
  type Executor, type Respond, type StaffToolContext, type ToolKit,
} from "./toolkit.server";

/**
 * Task-shaped staff tools over existing domain operations. Changes that reach students or parents are two-step: a
 * prepare tool returns a preview and a confirmation id, and only confirm_action runs it (once, within ten minutes, with
 * exactly the previewed input). Domain tool sets live beside this file and contribute their own executors.
 */
export { ToolMessage, type StaffToolContext } from "./toolkit.server";

const target = z.strictObject({
  kind: z.enum(["academy", "level", "group", "session", "class", "assignment", "exam", "student", "staff"]),
  id: z.string().max(40).optional().describe("Omit for academy and staff. Find ids with search_announcement_audience."),
});
const audience = {
  mode: z.enum(["students", "staff"]).describe("students reaches students (and parents per delivery); staff reaches staff only."),
  delivery: z.enum(["students", "parents", "both"]).nullable().describe("Required for mode students; null for mode staff."),
  targets: z.array(target).min(1).max(50),
};
const composer = { title: z.string().trim().min(1).max(200), body: z.string().min(1).max(10000), ...audience };
const announcementInput = (input: { title: string; body: string; mode: "students" | "staff"; delivery: "students" | "parents" | "both" | null; targets: { kind: string; id?: string }[] }) => ({
  title: input.title, body: input.body, mode: input.mode, delivery: input.mode === "staff" ? null : input.delivery,
  targets: input.targets.map(item => ({ kind: item.kind, id: item.id ?? null })), records: [], publishOn: null,
});
/** A short, list-friendly projection of an announcement. */
const summary = (item: { id: string; state: string; title: string; mode: string; delivery: string | null; version: number; scheduledFor: string | null; publishedAt: string | null; updatedAt: string; targets: { kind: string; id: string | null; label: string }[]; recipients?: unknown }) => ({
  id: item.id, state: item.state, title: item.title, mode: item.mode, delivery: item.delivery, version: item.version,
  scheduledFor: item.scheduledFor, publishedAt: item.publishedAt, updatedAt: item.updatedAt, targets: item.targets, recipients: item.recipients ?? null,
});

/** Executors for confirmed actions, keyed by the action name stored with the confirmation. */
const executors: Record<string, Executor> = {
  ...attendanceExecutors, ...studentExecutors, ...assignmentExecutors, ...examExecutors, ...sessionExecutors, ...reportExecutors,
  "announcement.send": async (context, academy, input: { id: string; expectedVersion: number | null; input: unknown; action: "publish" | "schedule"; scheduledFor: string | null }) => {
    const saved = unwrap(await saveAnnouncement({ academyId: academy, ...input }, context.authority));
    audit(context, academy, input.action === "publish" ? "announcement.publish" : "announcement.schedule", saved.id);
    return { announcement: summary(saved) };
  },
  "lesson.schedule_publication": async (context, academy, input: { lessonId: string; date: string; time: string; generation: number }) => {
    const schedule = unwrap(await scheduleLessonPublication({ academyId: academy, ...input }, context.authority));
    audit(context, academy, "lesson.schedule_publication", input.lessonId);
    return { lessonId: input.lessonId, schedule };
  },
};

export function registerStaffTools(server: McpServer, context: StaffToolContext, respond: Respond, securitySchemes: unknown, writeSchemes: unknown) {
  const read = { annotations: readOnly, _meta: { securitySchemes } };
  const write = (annotations: typeof lowRisk) => ({ annotations, _meta: { securitySchemes: writeSchemes } });
  const { authority } = context;
  const academy = (id?: string) => context.academy(id).id;
  const kit: ToolKit = { server, context, respond, read, write, academy };
  registerAttendanceTools(kit);
  registerStudentTools(kit);
  registerAssignmentTools(kit);
  registerExamTools(kit);
  registerSessionTools(kit);
  registerConcernTools(kit);
  registerGroupTools(kit);
  registerReportTools(kit);

  server.registerTool("list_announcements", {
    title: "List announcements", description: "List announcements you sent, your drafts, or ones you received, newest first. Filter by state or text; pass nextCursor to continue.",
    inputSchema: z.strictObject({
      academyId, box: z.enum(["sent", "drafts", "received"]).default("sent"),
      state: z.enum(["published", "withdrawn", "draft", "scheduled", "failed"]).optional(), query: z.string().max(100).optional(),
      cursor: z.strictObject({ before: z.string(), beforeId: z.guid() }).optional(), limit: z.number().int().min(1).max(25).default(10),
    }), ...read,
  }, ({ academyId: id, box, state, query, cursor, limit }) => respond(async () => {
    const page = unwrap(await listAnnouncements({ academyId: academy(id), box, status: state ?? null, query: query ?? "", cursor: cursor ?? null, limit }, authority));
    return { announcements: page.items.map(summary), nextCursor: nextCursor(page.items, limit) };
  }));

  server.registerTool("get_announcement", {
    title: "Read announcement", description: "Read one announcement with its body, audience, recipients, version and the actions you may take on it.",
    inputSchema: z.strictObject({ academyId, id: z.guid() }), ...read,
  }, ({ academyId: id, id: announcementId }) => respond(async () => {
    const item = unwrap(await getAnnouncement({ academyId: academy(id), id: announcementId }, authority));
    return { announcement: { ...summary(item), body: item.body, actions: item.actions } };
  }));

  server.registerTool("search_announcement_audience", {
    title: "Find announcement audience", description: "Find grades, groups, sessions, classes, assignments, exams or students you may address, with the ids announcement targets need.",
    inputSchema: z.strictObject({
      academyId, query: z.string().max(100).default(""),
      kind: z.enum(["level", "group", "session", "class", "assignment", "exam", "student"]).optional(),
    }), ...read,
  }, ({ academyId: id, query, kind }) => respond(async () => ({
    options: unwrap(await searchAudience({ academyId: academy(id), query, kind: kind ?? null }, authority)),
  })));

  server.registerTool("preview_announcement_audience", {
    title: "Count announcement recipients", description: "Count how many students, parents or staff an audience reaches, without saving anything.",
    inputSchema: z.strictObject({ academyId, ...audience }), ...read,
  }, ({ academyId: id, ...value }) => respond(async () => ({
    recipients: unwrap(await previewAudience({ academyId: academy(id), audience: announcementInput({ title: "", body: "", ...value }) }, authority)),
  })));

  server.registerTool("get_lesson_publication", {
    title: "Read lesson publication", description: "Read a lesson's scheduled publication (state, time, generation) and whether draft edits are waiting to publish. Managers only.",
    inputSchema: z.strictObject({ academyId, lessonId: z.guid() }), ...read,
  }, ({ academyId: id, lessonId }) => respond(async () => ({
    lessonId, ...unwrap(await loadLessonPublication(academy(id), lessonId, authority)),
  })));

  if (!context.canEdit) return;

  server.registerTool("save_announcement_draft", {
    title: "Save announcement draft", description: "Create or update an announcement draft. Nobody is notified. Omit id to create; to update pass id and the version from get_announcement.",
    inputSchema: z.strictObject({ academyId, id: z.guid().optional(), expectedVersion: version.optional(), ...composer }), ...write(lowRisk),
  }, ({ academyId: id, id: announcementId, expectedVersion, ...value }) => respond(async () => {
    const target = academy(id);
    const saved = unwrap(await saveAnnouncement({
      academyId: target, id: announcementId ?? crypto.randomUUID(), expectedVersion: announcementId ? expectedVersion ?? null : null,
      input: announcementInput(value), action: "draft", scheduledFor: null,
    }, authority));
    audit(context, target, "announcement.draft", saved.id);
    return { announcement: summary(saved) };
  }));

  server.registerTool("prepare_send_announcement", {
    title: "Prepare to send announcement", description: "Preview publishing an announcement now, or scheduling it, with its recipient counts. Returns a confirmationId; nothing is sent until confirm_action. Show the preview to the user and get their explicit approval first.",
    inputSchema: z.strictObject({
      academyId, id: z.guid().optional().describe("An existing draft to send; omit to send a new announcement."),
      expectedVersion: version.optional(), ...composer,
      sendAt: z.iso.datetime({ offset: true }).optional().describe("Schedule for this time (ISO 8601 with offset). Omit to publish immediately."),
    }), ...write(prepares),
  }, ({ academyId: id, id: announcementId, expectedVersion, sendAt, ...value }) => respond(async () => {
    const target = academy(id);
    const input = announcementInput(value);
    const recipients = unwrap(await previewAudience({ academyId: target, audience: input }, authority));
    const action = sendAt ? "schedule" as const : "publish" as const;
    return context.pending.put("announcement.send", target, {
      id: announcementId ?? crypto.randomUUID(), expectedVersion: announcementId ? expectedVersion ?? null : null,
      input, action, scheduledFor: sendAt ?? null,
    }, { action: sendAt ? "Schedule announcement" : "Publish announcement now", academy: context.academy(id).name,
      title: input.title, body: input.body, mode: input.mode, delivery: input.delivery, targets: input.targets, recipients, sendAt: sendAt ?? null });
  }));

  server.registerTool("cancel_announcement_schedule", {
    title: "Cancel scheduled announcement", description: "Stop a scheduled announcement from sending; it returns to drafts. Pass the version from get_announcement.",
    inputSchema: z.strictObject({ academyId, id: z.guid(), expectedVersion: version }), ...write(lowRisk),
  }, ({ academyId: id, ...value }) => respond(async () => {
    const target = academy(id);
    const saved = unwrap(await cancelSchedule({ academyId: target, ...value }, authority));
    audit(context, target, "announcement.cancel_schedule", saved.id);
    return { announcement: summary(saved) };
  }));

  server.registerTool("prepare_schedule_lesson_publication", {
    title: "Prepare lesson publication", description: "Preview scheduling a lesson's draft to publish to students at a date and time in academy (Cairo) time. Returns a confirmationId; nothing changes until confirm_action. Managers only.",
    inputSchema: z.strictObject({
      academyId, lessonId: z.guid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-MM-DD, academy time."),
      time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe("HH:MM, 24-hour academy time."),
    }), ...write(prepares),
  }, ({ academyId: id, lessonId, date, time }) => respond(async () => {
    const target = academy(id);
    const [lesson, publication] = await Promise.all([
      getMcpLesson(authority, target, lessonId), loadLessonPublication(target, lessonId, authority).then(unwrap),
    ]);
    const generation = publication.schedule?.generation ?? 0;
    return context.pending.put("lesson.schedule_publication", target, { lessonId, date, time, generation }, {
      action: publication.schedule?.state === "pending" ? "Reschedule lesson publication" : "Schedule lesson publication",
      academy: context.academy(id).name, lesson: lesson.title, draftVersion: lesson.version, publishAt: `${date} ${time} (academy time)`,
      currentSchedule: publication.schedule,
    });
  }));

  server.registerTool("cancel_lesson_publication", {
    title: "Cancel lesson publication", description: "Cancel a lesson's pending scheduled publication. Pass the generation from get_lesson_publication. Managers only.",
    inputSchema: z.strictObject({ academyId, lessonId: z.guid(), generation: z.number().int().positive() }), ...write(lowRisk),
  }, ({ academyId: id, ...value }) => respond(async () => {
    const target = academy(id);
    const schedule = unwrap(await cancelLessonPublication({ academyId: target, ...value }, authority));
    audit(context, target, "lesson.cancel_publication", value.lessonId);
    return { lessonId: value.lessonId, schedule };
  }));

  server.registerTool("confirm_action", {
    title: "Confirm prepared action", description: "Run an action prepared by a prepare_ tool, exactly as previewed. Call only after the user explicitly approved that preview. Each confirmationId works once and expires after ten minutes.",
    inputSchema: z.strictObject({ confirmationId: z.string().regex(/^[a-f0-9]{32}$/) }), ...write(confirms),
  }, ({ confirmationId }) => respond(async () => {
    const pending = await context.pending.take(confirmationId);
    if (!pending) throw new ToolMessage("This confirmation is unknown, expired or already used. Prepare the action again.");
    // Memberships are rechecked for this request; the domain rechecks role, versions and state.
    const target = academy(pending.academyId);
    const execute = executors[pending.action];
    if (!execute) throw new ToolMessage("This confirmation is unknown, expired or already used. Prepare the action again.");
    return { confirmed: pending.action, ...(await execute(context, target, pending.input as never)) };
  }));
}
