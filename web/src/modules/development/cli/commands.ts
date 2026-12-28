import "@tanstack/react-start/server-only";

import { z } from "zod";

import { ARTWORKS } from "@/lib/artwork/catalog";
import { artworkColorSchema, artworkIdSchema } from "@/lib/artwork/schema";
import { academyMember } from "@/lib/supabase/membership";
import { assignmentAcademy, createAssignment, getAssignment, listAssignments, listMarks, recordWork, saveMarks } from "@/modules/assignments/server";
import { listRecordConcerns, readConcernRecords, searchConcernRecords, sendConcernRecords } from "@/modules/concerns/records.server";
import { CONCERN_RECORD_SEARCH_KINDS, concernLinkKindSchema } from "@/modules/concerns/validation";
import { saveNote } from "@/modules/notes/server";
import { examAcademy, getExam, getStudent, listExams } from "@/modules/exams/server";
import { correctAnnouncement, getAnnouncement, getScope, listAnnouncements, saveAnnouncement, searchAudience, setScope, withdrawAnnouncement } from "@/modules/announcements/server";
import { encodeAvatar } from "@/modules/account/image.server";

import { adminClient, rpc } from "../service";
import type { CliContext } from "./grants";
import { replacedParts, type CliResult } from "./results";

/**
 * The developer data CLI's typed operation catalogue (docs/technical/dev-data-cli.md). The terminal CLI and data
 * scripts discover it at runtime, so a new operation needs no CLI change. Reads and ordinary writes run as the
 * developer through the owning domain services (normal staff permissions, validation, versions and history).
 * Synthetic-only writes call one scoped private database operation each, which revalidates the grant, run and target
 * in its own transaction. Every student and assessment ID is checked against the grant's run first. No operation
 * accepts SQL, code or table names.
 */

const guid = z.guid();
const score = z.string().trim().regex(/^\d{1,4}(\.\d{1,2})?$/);
const paperExam = z.object({
  scenario: z.enum(["paper-exam-unmarked", "paper-exam-partial"]), examId: guid, studentRecordId: guid,
  receivedAt: z.iso.datetime({ offset: true }), marks: z.array(z.object({ questionId: guid, score }).strict()).max(300).default([]),
}).strict();
const lesson = z.object({
  levelId: z.string().min(1).max(40), title: z.string().trim().min(1).max(200), description: z.string().max(10000).default(""),
  accessDays: z.number().int().min(1).max(3650).default(7),
  videos: z.array(z.object({ title: z.string().trim().min(1).max(250), durationSeconds: z.number().min(1).max(43200) }).strict()).min(1).max(20),
  assignmentIds: z.array(guid).max(10).default([]),
}).strict();
const progress = z.object({ studentRecordId: guid, lessonId: guid, state: z.enum(["unopened", "partial", "completed"]) }).strict();
const timeline = z.object({ studentRecordId: guid, lessonIds: z.tuple([guid, guid, guid, guid]) }).strict();
const retime = z.object({ studentRecordId: guid, lessonId: guid, startsAt: z.iso.datetime({ offset: true }) }).strict();
const sectionArtwork = z.object({
  sections: z.array(z.object({ sectionId: guid, artwork: artworkIdSchema.nullable(), color: artworkColorSchema.default(null) }).strict()
    .refine((value) => value.artwork !== null || value.color === null, "A color needs an artwork")).min(1).max(500),
}).strict();
const announcementBody = z.object({
  title: z.string().trim().min(1).max(150), body: z.string().min(1).max(5000), mode: z.enum(["students", "staff"]).default("students"),
  delivery: z.enum(["students", "parents", "both"]).nullable().default("both"),
  targets: z.array(z.object({ kind: z.enum(["academy", "level", "group", "session", "class", "assignment", "exam", "student", "staff"]), id: z.string().max(40).nullable().default(null) }).strict()).min(1).max(100),
  class: z.union([z.object({ sessionId: guid }).strict(), z.object({ scheduleId: guid, date: z.iso.date(), startsAt: z.string() }).strict()]).nullable().default(null),
}).strict();
const announcementSave = z.object({
  announcementId: guid.describe("The create identity: a new UUID per announcement, reused on retry."),
  announcement: announcementBody, action: z.enum(["draft", "schedule", "publish"]).default("draft"),
  scheduledFor: z.iso.datetime({ offset: true }).nullable().default(null),
}).strict();
const staffAccount = z.string().regex(/^account:staff:[a-z0-9-]+$/);
const announcementAs = z.object({
  account: staffAccount.describe("Logical id of the registered synthetic staff account to act as (see `staff`)"),
  command: z.enum(["save", "correct", "withdraw", "scope"]),
  announcementId: guid.optional().describe("save: the create identity; correct/withdraw: the announcement"),
  announcement: announcementBody.optional(), action: z.enum(["draft", "schedule", "publish"]).optional(),
  scheduledFor: z.iso.datetime({ offset: true }).nullable().optional(),
  title: z.string().trim().min(1).max(150).optional(), body: z.string().min(1).max(5000).optional(),
  instructor: staffAccount.optional().describe("scope: the registered instructor whose scope is replaced"),
  items: z.array(z.object({ kind: z.enum(["level", "group"]), id: z.string().min(1).max(40) }).strict()).max(200).optional(),
}).strict().refine((value) => ({
  save: Boolean(value.announcementId && value.announcement && value.action),
  correct: Boolean(value.announcementId && value.title && value.body),
  withdraw: Boolean(value.announcementId),
  scope: Boolean(value.instructor && value.items),
})[value.command], "Missing fields for this command");
const announcementActivity = z.object({
  announcementId: guid,
  entries: z.array(z.object({
    kind: z.enum(["student", "parent", "staff"]),
    id: guid.optional().describe("studentRecordId, for student and parent entries"),
    account: z.string().regex(/^account:staff:[a-z0-9-]+$/).optional().describe("Logical id of a registered synthetic staff account, for staff entries"),
    read: z.boolean(), emoji: z.string().min(1).max(16).nullable().default(null),
  }).strict().refine((entry) => entry.kind === "staff" ? Boolean(entry.account) && !entry.id : Boolean(entry.id) && !entry.account)).min(1).max(500),
}).strict();
const sharedStudent = z.object({
  sourceAcademy: z.string().min(1).max(100).describe("Slug, academy ID, or run ID of the source academy covered by this grant"),
  sourceStudentRecordId: guid.describe("Registered primary synthetic student's annual_student_record_id in the source academy"),
  logicalId: z.string().regex(/^account:student:[a-z0-9-]+$/).optional().describe("Optional logical ID in the target run; defaults to account:student:shared-<prefix>"),
  levelId: z.string().min(1).max(40),
  trackId: guid.nullable().default(null),
  participationType: z.enum(["in_person", "online_only"]).default("in_person"),
  primaryGroupId: guid.nullable().default(null),
  enrolledAt: z.iso.datetime({ offset: true }).nullable().default(null),
}).strict();
const avatar = z.object({
  account: z.string().regex(/^account:(student|staff):[a-z0-9-]+$/).describe("Registered synthetic logical account ID from `students` or `staff`"),
  imageBase64: z.string().max(1_300_000).nullable().default(null).describe("Source JPEG, PNG or WebP as base64. Null removes the picture."),
}).strict();
const key = { key: guid.describe("Idempotency key: a new UUID per intended change, reused for a retry of the same change.") };
const concernResult = <T>(result: { ok: true; data: T } | { ok: false; code: string }): CliResult => result.ok ? { ok: true, data: result.data } : fail(result.code === "validation" ? "invalid_request" : result.code);

const fail = (error: string, extra: Record<string, unknown> = {}): CliResult => ({ ok: false, error, ...extra });
const read = <T>(result: { ok: true; data: T } | { ok: false; status: number }): CliResult =>
  result.ok ? { ok: true, data: result.data } : fail(result.status === 404 ? "not_found" : result.status === 403 ? "forbidden" : result.status === 400 ? "invalid_request" : "unavailable");

async function registeredStudent({ config, grant }: CliContext, recordId: string) {
  return (await rpc<unknown>(config, "dev_run_student", { p_run_id: grant.runId, p_record_id: recordId })) !== null;
}
const ownAssignment = async ({ grant, authority }: CliContext, id: string) => (await assignmentAcademy(id, authority).catch(() => null)) === grant.academyId;
const ownExam = async ({ grant, authority }: CliContext, id: string) => (await examAcademy(id, authority).catch(() => null)) === grant.academyId;

async function openYear({ grant, authority }: CliContext) {
  const { data } = await authority.db.from("academic_years").select("id,start_year").eq("academy_id", grant.academyId).is("closed_at", null).maybeSingle();
  return data;
}
async function studentRow(context: CliContext, assignmentId: string, recordId: string) {
  const list = await listMarks({ academyId: context.grant.academyId, assignmentId, filter: "all", limit: 1000 }, context.authority);
  if (!list.ok) return list;
  return { ok: true as const, data: list.data.students.find((student) => student.recordId === recordId) ?? null };
}

const SCOPED_ERRORS = new Set(["validation", "invalid_marks", "unauthorized", "busy", "not_found", "idempotency_conflict", "unregistered_student",
  "not_eligible", "invalid_state", "year_unavailable", "exam_not_closed", "not_paper_exam", "invalid_received_at", "existing_work",
  "invalid_level", "invalid_track", "invalid_group", "invalid_enrolled_at", "same_academy", "academy_unavailable", "existing_student",
  "invalid_assessment", "not_published", "no_videos", "progress_unavailable", "extension_used", "timeline_window_unavailable",
  "unregistered_account", "existing_announcement", "not_recipient", "invalid_avatar"]);

/** Calls one scoped private operation for this grant; the database revalidates the grant before anything else. */
async function scoped(context: CliContext, name: string, args: Record<string, unknown>, apply: boolean): Promise<CliResult> {
  const { config, grant } = context;
  const { data, error } = await adminClient(config).rpc(name, {
    p_grant_id: grant.id, p_token_hash: grant.tokenHash, p_project_ref: grant.projectRef, ...args, p_apply: apply,
  });
  if (error) {
    const code = error.code === "P0001" && (SCOPED_ERRORS.has(error.message) || error.message.startsWith("announcement_"))
      ? (error.message === "validation" ? "invalid_request" : error.message) : "unavailable";
    if (apply) log(context, name, { ...args, outcome: code });
    return fail(code);
  }
  if (apply) log(context, name, { ...args, outcome: (data as { replayed?: boolean }).replayed ? "replayed" : "applied" });
  return { ok: true, data };
}

type Operation<S extends z.ZodType> = { writes: boolean; description: string; input: S; run: (context: CliContext, input: z.infer<S>) => Promise<CliResult> };
const op = <S extends z.ZodType>(definition: Operation<S>) => definition as unknown as Operation<z.ZodType>;

export const OPERATIONS: Record<string, Operation<z.ZodType>> = {
  context: op({
    writes: false, description: "The selected academy, run, open year, levels, your staff role and every academy the grant covers.", input: z.object({}).strict(),
    run: async (context) => {
      const { grant, authority } = context;
      const [member, year, levels] = await Promise.all([
        academyMember(grant.academyId, authority), openYear(context),
        authority.db.from("academy_levels").select("level_id,sort_order").eq("academy_id", grant.academyId).order("sort_order"),
      ]);
      return { ok: true, data: {
        academy: { id: grant.academyId, slug: grant.academySlug, name: grant.academyName }, runId: grant.runId, projectRef: grant.projectRef,
        academicYear: year ? { id: year.id, startYear: year.start_year } : null, levels: (levels.data ?? []).map((level) => level.level_id),
        staffRole: member?.role ?? null, expiresAt: grant.expiresAt, academies: context.academies,
      } };
    },
  }),
  students: op({
    writes: false, description: "Registered synthetic students of the run, with their student record IDs.", input: z.object({}).strict(),
    run: async ({ config, grant }) => {
      const targets = await rpc<{ students: { logical_id: string; display_name: string; annual_student_record_id: string; participation_type?: string; shared?: boolean; academies?: string[] }[] } | null>(config, "dev_run_targets", { p_run_id: grant.runId });
      return { ok: true, data: (targets?.students ?? []).map((student) => ({
        logicalId: student.logical_id, name: student.display_name, studentRecordId: student.annual_student_record_id,
        participationType: student.participation_type ?? null,
        ...(student.shared ? { shared: true, academies: student.academies ?? [] } : {}),
      })) };
    },
  }),
  groups: op({
    writes: false, description: "Active groups and tracks of the academy's open year.", input: z.object({}).strict(),
    run: async (context) => {
      const { grant, authority } = context;
      const year = await openYear(context);
      if (!year) return fail("year_unavailable");
      const [groups, tracks] = await Promise.all([
        authority.db.from("groups").select("id,name,level_id,track_id").eq("academy_id", grant.academyId).eq("academic_year_id", year.id).is("archived_at", null).order("name"),
        authority.db.from("academy_tracks").select("id,name,level_id").eq("academy_id", grant.academyId).order("sort_order"),
      ]);
      if (groups.error || tracks.error) return fail("unavailable");
      const trackOf = new Map((tracks.data ?? []).map((track) => [track.id, track.name]));
      return { ok: true, data: {
        groups: (groups.data ?? []).map((group) => ({ id: group.id, name: group.name, levelId: group.level_id, trackId: group.track_id, trackName: group.track_id ? (trackOf.get(group.track_id) ?? null) : null })),
        tracks: (tracks.data ?? []).map((track) => ({ id: track.id, name: track.name, levelId: track.level_id })),
      } };
    },
  }),
  "shared-student.preview": op({
    writes: false, description: "Preview linking a registered primary synthetic student from another academy of this grant into the selected academy. Writes nothing.",
    input: sharedStudent,
    run: (context, input) => runSharedStudent(context, input, null, false),
  }),
  "shared-student.link": op({
    writes: true, description: "Link a registered primary synthetic student from another academy of this grant into the selected academy, creating their student profile, open-year annual record and shared registry row.",
    input: sharedStudent.extend(key),
    run: (context, input) => runSharedStudent(context, input, input.key, true),
  }),
  "avatar.preview": op({
    writes: false, description: "Preview replacing or removing the picture of a registered synthetic student or staff account. Writes nothing.", input: avatar,
    run: (context, input) => setSyntheticAvatar(context, input, null, false),
  }),
  "avatar.set": op({
    writes: true, description: "Replace or remove the picture of a registered synthetic student or staff account. imageBase64 is a JPEG, PNG or WebP source, or null to remove it.", input: avatar.extend(key),
    run: (context, input) => setSyntheticAvatar(context, input, input.key, true),
  }),
  assignments: op({
    writes: false, description: "Assignments of the academy, newest first.",
    input: z.object({ state: z.enum(["active", "closed", "archived"]).nullable().default(null), limit: z.number().int().min(1).max(100).default(50), offset: z.number().int().min(0).default(0) }).strict(),
    run: async ({ grant, authority }, input) => read(await listAssignments({ academyId: grant.academyId, ...input }, authority)),
  }),
  assignment: op({
    writes: false, description: "One assignment with its parts, questions and version.", input: z.object({ assignmentId: guid }).strict(),
    run: async (context, { assignmentId }) => (await ownAssignment(context, assignmentId)) ? read(await getAssignment(context.grant.academyId, assignmentId, context.authority)) : fail("not_found"),
  }),
  "assignment.create": op({
    writes: true, description: "Create an assignment through the assignments domain as you. assignmentId is the create identity: reuse it on retry. draft is the staff authoring document (title, instructions, audience, levelId, trackId, groupIds, dueAt, parts).",
    input: z.object({ assignmentId: guid, draft: z.record(z.string(), z.unknown()) }).strict(),
    run: async (context, { assignmentId, draft }) => {
      const year = await openYear(context);
      if (!year) return fail("year_unavailable");
      const result = await createAssignment({ academyId: context.grant.academyId, academicYearId: year.id, assignmentId, draft: draft as never }, context.authority);
      log(context, "assignment.create", { assignmentId, outcome: result.ok ? "saved" : result.code });
      return result.ok ? { ok: true, data: result.assignment } : fail(result.code);
    },
  }),
  "assignment.work": op({
    writes: true, description: "Record a registered synthetic student's assignment work status (expected, submitted, late, missing, excused) through the domain.",
    input: z.object({ assignmentId: guid, studentRecordId: guid, expectedVersion: z.number().int().min(1), status: z.enum(["expected", "submitted", "late", "missing", "excused"]), receivedAt: z.iso.datetime({ offset: true }).nullable().default(null), note: z.string().max(500).default("") }).strict(),
    run: async (context, input) => {
      if (!await registeredStudent(context, input.studentRecordId)) return fail("unregistered_student");
      if (!await ownAssignment(context, input.assignmentId)) return fail("not_found");
      const result = await recordWork({ academyId: context.grant.academyId, assignmentId: input.assignmentId, recordId: input.studentRecordId, expectedVersion: input.expectedVersion, status: input.status, receivedAt: input.receivedAt, note: input.note }, context.authority);
      log(context, "assignment.work", { assignmentId: input.assignmentId, studentRecordId: input.studentRecordId, outcome: result.ok ? result.outcome : result.code });
      if (!result.ok) return fail(result.code);
      return result.outcome === "conflict" ? fail("conflict", { current: result.student }) : { ok: true, data: result };
    },
  }),
  marks: op({
    writes: false, description: "A registered synthetic student's current assignment record: work status, marks, answers and version.",
    input: z.object({ assignmentId: guid, studentRecordId: guid }).strict(),
    run: async (context, { assignmentId, studentRecordId }) => {
      if (!await registeredStudent(context, studentRecordId)) return fail("unregistered_student");
      if (!await ownAssignment(context, assignmentId)) return fail("not_found");
      const row = await studentRow(context, assignmentId, studentRecordId);
      return !row.ok ? read(row) : row.data ? { ok: true, data: row.data } : fail("not_recipient");
    },
  }),
  "marks.save": op({
    writes: true, description: "Save part marks, question answers and/or feedback through the assignments domain with the expected version. replaceAnswers must be true when a part mark replaces question-level entries.",
    input: z.object({
      assignmentId: guid, studentRecordId: guid, expectedVersion: z.number().int().min(1), ...key,
      marks: z.array(z.object({ partId: guid, score: score.nullable(), excusedReason: z.string().trim().min(1).max(500).optional() }).strict()).max(50).default([]),
      answers: z.array(z.union([
        z.object({ questionId: guid, choiceId: guid.nullable() }).strict(),
        z.object({ questionId: guid, score }).strict(),
        z.object({ questionId: guid, clear: z.literal(true) }).strict(),
      ])).max(1000).default([]),
      feedback: z.string().max(5000).optional(),
      replaceAnswers: z.boolean().default(false),
    }).strict().refine((input) => input.marks.length > 0 || input.answers.length > 0 || input.feedback !== undefined, "Send marks, answers or feedback."),
    run: async (context, save) => {
      const { grant, authority } = context;
      if (!await registeredStudent(context, save.studentRecordId)) return fail("unregistered_student");
      if (!await ownAssignment(context, save.assignmentId)) return fail("not_found");
      const row = await studentRow(context, save.assignmentId, save.studentRecordId);
      if (!row.ok) return read(row);
      const replaced = row.data ? replacedParts(row.data, save.marks) : [];
      // A part mark replaces that part's question-level entries; require explicit intent before writing.
      if (replaced.length > 0 && !save.replaceAnswers) return fail("replaces_answers", { parts: replaced, current: row.data });
      const result = await saveMarks({
        academyId: grant.academyId, assignmentId: save.assignmentId, recordId: save.studentRecordId, code: null, expectedVersion: save.expectedVersion,
        key: save.key, feedback: save.feedback, marks: save.marks, answers: save.answers,
      }, authority);
      log(context, "marks.save", { assignmentId: save.assignmentId, studentRecordId: save.studentRecordId, outcome: result.ok ? result.outcome : result.code });
      if (!result.ok) return fail(result.code, result.retryAfter ? { retryAfter: result.retryAfter } : {});
      if (result.outcome === "conflict") return fail("conflict", { current: result.student, key: save.key });
      return { ok: true, data: { outcome: result.outcome, workRecorded: result.workRecorded, replayed: result.replayed, replacedParts: replaced, key: save.key, student: result.student } };
    },
  }),
  exams: op({
    writes: false, description: "Closed exams of the academy.",
    input: z.object({ limit: z.number().int().min(1).max(100).default(25), offset: z.number().int().min(0).default(0) }).strict(),
    run: async ({ grant, authority }, { limit, offset }) => read(await listExams({ academyId: grant.academyId, phase: "closed", limit, offset }, authority)),
  }),
  exam: op({
    writes: false, description: "One exam with its parts and question IDs.", input: z.object({ examId: guid }).strict(),
    run: async (context, { examId }) => (await ownExam(context, examId)) ? read(await getExam(context.grant.academyId, examId, context.authority)) : fail("not_found"),
  }),
  "exam.student": op({
    writes: false, description: "A registered synthetic student's exam work, marks and result state (the staff marking read).",
    input: z.object({ examId: guid, studentRecordId: guid }).strict(),
    run: async (context, { examId, studentRecordId }) => {
      if (!await registeredStudent(context, studentRecordId)) return fail("unregistered_student");
      if (!await ownExam(context, examId)) return fail("not_found");
      return read(await getStudent(context.grant.academyId, examId, studentRecordId, context.authority));
    },
  }),
  "fixture.preview": op({
    writes: false, description: "Preview a named historical paper-exam fixture: the exact target and intended state. Writes nothing.", input: paperExam,
    run: (context, input) => scoped(context, "dev_paper_exam_fixture", paperArgs(input, null), false),
  }),
  "fixture.apply": op({
    writes: true, description: "Apply a named historical paper-exam fixture in one transaction. An identical retry with the same key returns the original receipt.",
    input: paperExam.extend(key),
    run: (context, input) => scoped(context, "dev_paper_exam_fixture", paperArgs(input, input.key), true),
  }),
  lessons: op({
    writes: false, description: "Lessons of the academy's open year with state, level and published revision.",
    input: z.object({ limit: z.number().int().min(1).max(200).default(50), offset: z.number().int().min(0).default(0) }).strict(),
    run: async (context, { limit, offset }) => {
      const { grant, authority } = context;
      const year = await openYear(context);
      if (!year) return fail("year_unavailable");
      const programs = await authority.db.from("content_programs").select("id,level_id,track_id").eq("academy_id", grant.academyId).eq("academic_year_id", year.id);
      const ids = (programs.data ?? []).map((program) => program.id);
      const lessons = await authority.db.from("content_lessons").select("id,program_id,state,published_revision,draft,created_at")
        .eq("academy_id", grant.academyId).in("program_id", ids.length ? ids : [grant.academyId]).order("created_at", { ascending: false }).range(offset, offset + limit - 1);
      if (programs.error || lessons.error) return fail("unavailable");
      const levelOf = new Map((programs.data ?? []).map((program) => [program.id, program]));
      return { ok: true, data: (lessons.data ?? []).map((row) => ({
        id: row.id, title: (row.draft as { title?: string } | null)?.title ?? null, state: row.state, publishedRevision: row.published_revision,
        levelId: levelOf.get(row.program_id)?.level_id ?? null, trackId: levelOf.get(row.program_id)?.track_id ?? null,
      })) };
    },
  }),
  "lesson.preview": op({
    writes: false, description: "Preview a synthetic published lesson with placeholder videos and attached assignments. Writes nothing.", input: lesson,
    run: (context, input) => scoped(context, "dev_lesson_create", lessonArgs(input, null), false),
  }),
  "lesson.create": op({
    writes: true, description: "Create a published synthetic lesson with placeholder videos and attached assignments of its level.", input: lesson.extend(key),
    run: (context, input) => scoped(context, "dev_lesson_create", lessonArgs(input, input.key), true),
  }),
  progress: op({
    writes: false, description: "A registered synthetic student's learning progress and access for one lesson (the staff student-learning read).",
    input: z.object({ studentRecordId: guid, lessonId: guid }).strict(),
    run: async (context, { studentRecordId, lessonId }) => {
      if (!await registeredStudent(context, studentRecordId)) return fail("unregistered_student");
      for (let offset = 0; offset <= 2400; offset += 24) {
        const { data, error } = await context.authority.db.rpc("staff_student_learning", { p_academy_id: context.grant.academyId, p_record_id: studentRecordId, p_offset: offset });
        if (error) return fail(error.message === "forbidden" ? "forbidden" : error.message === "not_found" ? "not_found" : "unavailable");
        const page = data as { total: number; started: number; completed: number; lessons: { id: string }[] };
        const found = page.lessons.find((row) => row.id === lessonId);
        if (found) return { ok: true, data: { lesson: found, summary: { total: page.total, started: page.started, completed: page.completed } } };
        if (offset + 24 >= page.total) break;
      }
      return fail("not_found");
    },
  }),
  concerns: op({
    writes: false, description: "Your ongoing concerns in the academy (Staff room first). concernRecords says whether it takes concern records (formal concerns only).",
    input: z.object({}).strict(),
    run: async ({ grant, authority }) => concernResult(await listRecordConcerns(grant.academyId, authority)),
  }),
  "concern.records": op({
    writes: false, description: "A concern's linked records and the records on its newest messages, as you see them (unavailable records have a null label).",
    input: z.object({ concernId: guid }).strict(),
    run: async ({ grant, authority }, { concernId }) => concernResult(await readConcernRecords(grant.academyId, concernId, authority)),
  }),
  "records.search": op({
    writes: false, description: "Academy records you can attach in a concern: one picker kind (student, group, session, schedule, assessment, submission, result, content_lesson), at most 20.",
    input: z.object({ concernId: guid, kind: z.enum(CONCERN_RECORD_SEARCH_KINDS), query: z.string().max(100).default("") }).strict(),
    run: async ({ grant, authority }, { concernId, kind, query }) => concernResult(await searchConcernRecords(grant.academyId, concernId, kind, query, authority)),
  }),
  "concern.message": op({
    writes: true, description: "Send a message with records (and optional text) to a concern you take part in, as you. The key is the message ID, so a retry returns the original message.",
    input: z.object({ concernId: guid, body: z.string().trim().min(1).max(4000).nullable().default(null), ...key,
      records: z.array(z.object({ kind: concernLinkKindSchema, id: guid }).strict()).min(1).max(10) }).strict(),
    run: async (context, input) => {
      const result = await sendConcernRecords({ academyId: context.grant.academyId, concernId: input.concernId, messageId: input.key, body: input.body, records: input.records }, context.authority);
      log(context, "concern.message", { concernId: input.concernId, messageId: input.key, outcome: result.ok ? "sent" : result.code });
      return result.ok ? { ok: true, data: { messageId: result.message.id, seq: result.message.seq, records: result.message.records } } : concernResult(result);
    },
  }),
  "progress.preview": op({
    writes: false, description: "Preview setting a student's lesson progress (unopened, partial or completed). Writes nothing.", input: progress,
    run: (context, input) => scoped(context, "dev_lesson_progress", progressArgs(input, null), false),
  }),
  "progress.set": op({
    writes: true, description: "Set a registered synthetic student's learning activity for one published lesson: unopened, partial (first video 40%) or completed (all videos).",
    input: progress.extend(key),
    run: (context, input) => scoped(context, "dev_lesson_progress", progressArgs(input, input.key), true),
  }),
  artworks: op({
    writes: false, description: "The bundled artwork library: id, subject, title and the artwork's own primary color.", input: z.object({}).strict(),
    run: async () => ({ ok: true, data: ARTWORKS }),
  }),
  sections: op({
    writes: false, description: "Curriculum sections of the academy's open year with level, track, name and artwork (null color is the artwork's own).",
    input: z.object({ levelId: z.string().min(1).max(40).optional() }).strict(),
    run: async (context, { levelId }) => {
      const { grant, authority } = context;
      const year = await openYear(context);
      if (!year) return fail("year_unavailable");
      let programs = authority.db.from("content_programs").select("id,level_id,track_id").eq("academy_id", grant.academyId).eq("academic_year_id", year.id);
      if (levelId) programs = programs.eq("level_id", levelId);
      const found = await programs;
      const ids = (found.data ?? []).map((program) => program.id);
      const sections = await authority.db.from("content_curriculum_sections").select("id,program_id,name,artwork,artwork_color")
        .eq("academy_id", grant.academyId).in("program_id", ids.length ? ids : [grant.academyId]).order("name").limit(1000);
      if (found.error || sections.error) return fail("unavailable");
      const programOf = new Map((found.data ?? []).map((program) => [program.id, program]));
      return { ok: true, data: (sections.data ?? []).map((row) => ({
        id: row.id, name: row.name, levelId: programOf.get(row.program_id)?.level_id ?? null, trackId: programOf.get(row.program_id)?.track_id ?? null,
        artwork: row.artwork, color: row.artwork_color,
      })) };
    },
  }),
  "section-artwork.preview": op({
    writes: false, description: "Preview setting or clearing artwork on sections of the open year. Writes nothing.", input: sectionArtwork,
    run: (context, input) => scoped(context, "dev_section_artwork", { p_key: null, p_sections: input.sections }, false),
  }),
  "section-artwork.set": op({
    writes: true, description: "Set or clear artwork (and color; null keeps the artwork's own) on up to 500 sections of the synthetic academy's open year.",
    input: sectionArtwork.extend(key),
    run: (context, input) => scoped(context, "dev_section_artwork", { p_key: input.key, p_sections: input.sections }, true),
  }),
  "progress.activity": op({
    writes: false, description: "Read the staff Online Timeline for a registered synthetic student.",
    input: z.object({ studentRecordId: guid }).strict(),
    run: async (context, { studentRecordId }) => {
      if (!await registeredStudent(context, studentRecordId)) return fail("unregistered_student");
      const { data, error } = await context.authority.db.rpc("staff_student_activity", {
        p_academy_id: context.grant.academyId, p_record_id: studentRecordId,
      });
      return error ? fail("unavailable") : { ok: true, data };
    },
  }),
  "progress-timeline.preview": op({
    writes: false, description: "Preview replacing playback on four existing lessons in order: two days, five days, expired unwatched, 48-hour self-serve.",
    input: timeline,
    run: (context, input) => scoped(context, "dev_progress_timeline", timelineArgs(input, null), false),
  }),
  "progress-timeline.apply": op({
    writes: true, description: "Replace playback on four existing lessons and record the synthetic student's expired access and self-serve extension.",
    input: timeline.extend(key),
    run: (context, input) => scoped(context, "dev_progress_timeline", timelineArgs(input, input.key), true),
  }),
  "progress-retime.preview": op({
    writes: false, description: "Preview shifting existing playback and its access window to a different date.",
    input: retime,
    run: (context, input) => scoped(context, "dev_progress_retime", retimeArgs(input, null), false),
  }),
  "progress-retime.set": op({
    writes: true, description: "Shift playback and its access window together for one existing synthetic student and lesson.",
    input: retime.extend(key),
    run: (context, input) => scoped(context, "dev_progress_retime", retimeArgs(input, input.key), true),
  }),
  staff: op({
    writes: false, description: "Registered synthetic staff accounts of the run: logical id, role and name (for announcement-as and staff announcement activity).",
    input: z.object({}).strict(),
    run: async ({ config, grant }) => {
      const staff = await rpc<{ logical_id: string; role: string; display_name: string; user_id: string }[] | null>(config, "dev_run_staff", { p_run_id: grant.runId });
      return { ok: true, data: (staff ?? []).map((entry) => ({ account: entry.logical_id, role: entry.role, name: entry.display_name, userId: entry.user_id })) };
    },
  }),
  announcements: op({
    writes: false, description: "Announcements of the academy you can see: box sent (published/withdrawn), drafts (draft/scheduled/failed) or received.",
    input: z.object({ box: z.enum(["sent", "drafts", "received"]).default("sent"), limit: z.number().int().min(1).max(50).default(25) }).strict(),
    run: async ({ grant, authority }, input) => announcementResult(await listAnnouncements({ academyId: grant.academyId, ...input }, authority)),
  }),
  announcement: op({
    writes: false, description: "One announcement as staff see it: audience, recipient and read counts, reactions, history and permitted actions.",
    input: z.object({ announcementId: guid }).strict(),
    run: async ({ grant, authority }, { announcementId }) => announcementResult(await getAnnouncement({ academyId: grant.academyId, id: announcementId }, authority)),
  }),
  "announcement-audience": op({
    writes: false, description: "Search announcement audience options you may target (grades, groups, sessions, classes, assessments, students), up to 20 per type.",
    input: z.object({ query: z.string().max(100).default(""), kind: z.enum(["level", "group", "session", "class", "assignment", "exam", "student"]).nullable().default(null) }).strict(),
    run: async ({ grant, authority }, input) => announcementResult(await searchAudience({ academyId: grant.academyId, ...input }, authority)),
  }),
  "note.create": op({
    writes: true, description: "Add an academic note to one registered student. No external messages.",
    input: z.object({ ...key, studentRecordId: guid, body: z.string().trim().min(1).max(5000),
      student: z.boolean().default(false), parent: z.boolean().default(false) }).strict(),
    run: async (context, input) => {
      if (!await registeredStudent(context, input.studentRecordId)) return fail("unregistered_student");
      const error = await saveNote({ academyId: context.grant.academyId, id: input.key, note: {
        studentId: input.studentRecordId, sessionId: null, body: input.body, student: input.student, parent: input.parent, records: [],
      } }, context.authority);
      log(context, "note.create", { studentRecordId: input.studentRecordId, noteId: input.key, outcome: error ? "failed" : "saved" });
      return error ? fail("unavailable") : { ok: true, data: { noteId: input.key } };
    },
  }),
  "announcement.save": op({
    writes: true, description: "Create an announcement as you through the announcements domain and save it as a draft, schedule it or publish it now. Targets: academy, level, group, session, class, assignment, exam, student (student record id) or staff.",
    input: announcementSave,
    run: async (context, input) => {
      const result = await saveAnnouncement({ academyId: context.grant.academyId, id: input.announcementId, expectedVersion: null, input: input.announcement,
        action: input.action, scheduledFor: input.scheduledFor }, context.authority);
      log(context, "announcement.save", { announcementId: input.announcementId, outcome: result.ok ? result.data.state : result.code });
      return announcementResult(result);
    },
  }),
  "announcement.correct": op({
    writes: true, description: "Correct a published announcement's title and body as you (the previous text is kept in its history).",
    input: z.object({ announcementId: guid, expectedVersion: z.number().int().min(1), title: z.string().trim().min(1).max(150), body: z.string().min(1).max(5000) }).strict(),
    run: async (context, input) => {
      const result = await correctAnnouncement({ academyId: context.grant.academyId, id: input.announcementId, expectedVersion: input.expectedVersion, title: input.title, body: input.body }, context.authority);
      log(context, "announcement.correct", { announcementId: input.announcementId, outcome: result.ok ? "corrected" : result.code });
      return announcementResult(result);
    },
  }),
  "announcement.withdraw": op({
    writes: true, description: "Withdraw a published announcement as you.",
    input: z.object({ announcementId: guid, expectedVersion: z.number().int().min(1) }).strict(),
    run: async (context, input) => {
      const result = await withdrawAnnouncement({ academyId: context.grant.academyId, id: input.announcementId, expectedVersion: input.expectedVersion }, context.authority);
      log(context, "announcement.withdraw", { announcementId: input.announcementId, outcome: result.ok ? "withdrawn" : result.code });
      return announcementResult(result);
    },
  }),
  "announcement-scope": op({
    writes: false, description: "An instructor's announcement publishing scope (grades and groups) for the open year, with the available choices.",
    input: z.object({ userId: guid }).strict(),
    run: async ({ grant, authority }, { userId }) => announcementResult(await getScope({ academyId: grant.academyId, userId }, authority)),
  }),
  "announcement-scope.set": op({
    writes: true, description: "Replace an instructor's announcement publishing scope as you (management). An empty list removes all publishing scope.",
    input: z.object({ userId: guid, items: z.array(z.object({ kind: z.enum(["level", "group"]), id: z.string().min(1).max(40) }).strict()).max(200) }).strict(),
    run: async (context, input) => {
      const result = await setScope({ academyId: context.grant.academyId, userId: input.userId, items: input.items }, context.authority);
      log(context, "announcement-scope.set", { userId: input.userId, outcome: result.ok ? "saved" : result.code });
      return announcementResult(result);
    },
  }),
  "announcement-as.preview": op({
    writes: false, description: "Preview one announcement command (save, correct, withdraw, scope) as a registered synthetic staff account. Writes nothing.",
    input: announcementAs,
    run: (context, input) => scoped(context, "dev_announcement_as", asArgs(input, null), false),
  }),
  "announcement-as.apply": op({
    writes: true, description: "Run one announcement command as a registered synthetic staff account (its role and instructor scope apply): save (draft, schedule, publish), correct, withdraw, or set a registered instructor's scope.",
    input: announcementAs.safeExtend(key),
    run: (context, input) => scoped(context, "dev_announcement_as", asArgs(input, input.key), true),
  }),
  "announcement-activity.preview": op({
    writes: false, description: "Preview read state and reactions of registered synthetic recipients (students, their parent reports, staff) on a published announcement.",
    input: announcementActivity,
    run: (context, input) => scoped(context, "dev_announcement_activity", { p_key: null, p_announcement_id: input.announcementId, p_entries: input.entries }, false),
  }),
  "announcement-activity.set": op({
    writes: true, description: "Set read state and replace the reaction (null removes it) of registered synthetic recipients on a published announcement.",
    input: announcementActivity.extend(key),
    run: (context, input) => scoped(context, "dev_announcement_activity", { p_key: input.key, p_announcement_id: input.announcementId, p_entries: input.entries }, true),
  }),
};

function runSharedStudent(context: CliContext, input: z.infer<typeof sharedStudent>, requestKey: string | null, apply: boolean) {
  const source = (context.academies ?? []).find(
    (academy) => academy.slug === input.sourceAcademy || academy.id === input.sourceAcademy || academy.runId === input.sourceAcademy,
  );
  if (!source) return Promise.resolve(fail("academy_unavailable", { academies: context.academies ?? [] }));
  if (source.runId === context.grant.runId) return Promise.resolve(fail("same_academy"));
  return scoped(context, "dev_shared_student_link", {
    p_key: requestKey,
    p_source_run_id: source.runId,
    p_source_record_id: input.sourceStudentRecordId,
    p_logical_id: input.logicalId ?? null,
    p_level_id: input.levelId,
    p_track_id: input.trackId,
    p_participation_type: input.participationType,
    p_primary_group_id: input.primaryGroupId,
    p_enrolled_at: input.enrolledAt,
  }, apply);
}

async function setSyntheticAvatar(context: CliContext, input: z.infer<typeof avatar>, requestKey: string | null, apply: boolean): Promise<CliResult> {
  const account = await rpc<{ user_id?: string; kind?: string } | null>(context.config, "dev_account", {
    p_run_id: context.grant.runId, p_logical_id: input.account,
  });
  if (!account?.user_id || !account.kind) return fail("unregistered_account");
  let encoded: Uint8Array | null = null;
  if (input.imageBase64 !== null) {
    try { encoded = await encodeAvatar(new Uint8Array(Buffer.from(input.imageBase64, "base64"))); }
    catch { encoded = null; }
    if (!encoded) return fail("invalid_avatar");
  }
  if (!apply) return scoped(context, "dev_avatar_set", { p_key: null, p_account: input.account, p_avatar_path: input.imageBase64 === null ? null : "preview" }, false);
  const path = encoded ? `${account.user_id}/${requestKey}.webp` : null;
  const storage = adminClient(context.config).storage.from("avatars");
  let uploadedHere = false;
  if (encoded) {
    const uploaded = await storage.upload(path!, encoded, { contentType: "image/webp", upsert: false });
    if (uploaded.error && !/already exists|duplicate/i.test(uploaded.error.message)) return fail("unavailable");
    uploadedHere = !uploaded.error;
  }
  const result = await scoped(context, "dev_avatar_set", { p_key: requestKey, p_account: input.account, p_avatar_path: path }, true);
  if (!result.ok) {
    if (path && uploadedHere) await storage.remove([path]);
    return result;
  }
  const previous = (result.data as { previous?: string | null }).previous;
  if (previous && previous !== path) await storage.remove([previous]);
  return result;
}

function announcementResult<T>(result: { ok: true; data: T } | { ok: false; code: string }): CliResult {
  return result.ok ? { ok: true, data: result.data } : fail(result.code === "validation" ? "invalid_request" : result.code);
}
function asArgs(input: z.infer<typeof announcementAs>, requestKey: string | null) {
  const { account, command, ...rest } = input as z.infer<typeof announcementAs> & { key?: string };
  const { key: _key, ...args } = rest;
  void _key;
  return { p_key: requestKey, p_account: account, p_command: command, p_args: args };
}

function retimeArgs(input: z.infer<typeof retime>, requestKey: string | null) {
  return { p_key: requestKey, p_record_id: input.studentRecordId, p_lesson_id: input.lessonId, p_starts_at: input.startsAt };
}

function timelineArgs(input: z.infer<typeof timeline>, requestKey: string | null) {
  return { p_key: requestKey, p_record_id: input.studentRecordId, p_lesson_ids: input.lessonIds };
}

function paperArgs(input: z.infer<typeof paperExam>, requestKey: string | null) {
  return { p_key: requestKey, p_scenario: input.scenario, p_exam_id: input.examId, p_record_id: input.studentRecordId, p_received_at: input.receivedAt,
    p_marks: input.marks.map((mark) => ({ question_id: mark.questionId, score: mark.score })) };
}
function lessonArgs(input: z.infer<typeof lesson>, requestKey: string | null) {
  return { p_key: requestKey, p_level_id: input.levelId, p_title: input.title, p_description: input.description, p_access_days: input.accessDays,
    p_videos: input.videos.map((video) => ({ title: video.title, duration_seconds: video.durationSeconds })), p_assignment_ids: input.assignmentIds };
}
function progressArgs(input: z.infer<typeof progress>, requestKey: string | null) {
  return { p_key: requestKey, p_record_id: input.studentRecordId, p_lesson_id: input.lessonId, p_state: input.state };
}

/** The discoverable catalogue: name, whether it writes, description and JSON Schema of its input. */
export function catalogue() {
  return Object.entries(OPERATIONS).map(([name, operation]) => ({
    name, writes: operation.writes, description: operation.description, input: z.toJSONSchema(operation.input, { io: "input", unrepresentable: "any" }),
  }));
}

/** Runs one operation for an authenticated grant. Writes require the CLI's explicit apply flag. */
export async function runCommand(context: CliContext, command: string, raw: unknown, apply: boolean): Promise<CliResult> {
  const operation = Object.hasOwn(OPERATIONS, command) ? OPERATIONS[command] : null;
  if (!operation) return fail("unsupported_command", { commands: Object.keys(OPERATIONS) });
  if (operation.writes && !apply) return fail("apply_required");
  const parsed = operation.input.safeParse(raw ?? {});
  if (!parsed.success) return fail("invalid_request", { issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })) });
  return operation.run(context, parsed.data);
}

/** Structured audit line for writes: actor, run and target IDs only, never credentials or content. */
export function log(context: CliContext, command: string, detail: Record<string, unknown>) {
  const ids = Object.fromEntries(Object.entries(detail).filter(([name]) => /(_id|Id|outcome|scenario|state)$/.test(name) || name === "p_scenario" || name === "p_state"));
  console.info("edra.dev_cli.write", { developerId: context.grant.developerId, runId: context.grant.runId, grantId: context.grant.id, command, ...ids });
}
