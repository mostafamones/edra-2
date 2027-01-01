import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, readJson, snakeKeys, type ApiErrorCode } from "@/lib/api/http";
import { academyMember } from "@/lib/supabase/membership";
import { normalizeStudentCode } from "@/modules/students/contract";
import {
  assignmentAcademy, changeAssignmentState, correctScoring, createAssignment, getAssignment, listAssignments, listMarks, publishResults, recordWork,
  resolveStudent, saveMarks, studentCodesEnabled, updateAssignment,
} from "./data";
import { assignmentPermissions } from "./permissions";
import { listReceivedFiles, openReceivedFile } from "./received";
import {
  ASSIGNMENT_ACTIONS, ASSIGNMENT_AUDIENCES, ASSIGNMENT_STATES, PART_KINDS, WORK_STATUSES, type AssignmentDraft, type AssignmentErrorCode, type AssignmentFailure, type AssignmentResult,
  type StudentWork,
} from "./types";

/**
 * The assignments part of the external `/api/v1` contract (snake_case JSON), staff only. Student
 * submission endpoints are not part of it yet. Documented in docs/api/assignments.openapi.yaml.
 */

const API_CODES: Record<AssignmentErrorCode, ApiErrorCode> = {
  stale_basis: "ASSIGNMENT_CONFLICT",
  online_draft: "ASSIGNMENT_CONFLICT",
  not_qualified: "ASSIGNMENT_CONFLICT",
  source_locked: "ASSIGNMENT_CONFLICT",
  question_excluded: "INVALID_REQUEST",
  validation: "INVALID_REQUEST",
  forbidden: "FORBIDDEN",
  not_found: "NOT_FOUND",
  year_unavailable: "YEAR_CLOSED",
  assignment_conflict: "ASSIGNMENT_CONFLICT",
  invalid_audience: "INVALID_REQUEST",
  invalid_state: "ASSIGNMENT_NOT_OPEN",
  structure_locked: "INVALID_REQUEST",
  incomplete: "INVALID_REQUEST",
  has_activity: "INVALID_REQUEST",
  not_recipient: "NOT_A_RECIPIENT",
  invalid_score: "INVALID_SCORE",
  unknown_part: "UNKNOWN_PART",
  assignment_closed: "ASSIGNMENT_CLOSED",
  has_marks: "HAS_MARKS",
  student_codes_disabled: "STUDENT_CODES_DISABLED",
  student_code_not_found: "STUDENT_CODE_NOT_FOUND",
  student_code_retired: "STUDENT_CODE_RETIRED",
  student_code_ambiguous: "STUDENT_CODE_AMBIGUOUS",
  student_changed: "STUDENT_CHANGED",
  idempotency_conflict: "IDEMPOTENCY_CONFLICT",
  throttled: "THROTTLED",
  unavailable: "INTERNAL",
};

const fail = (context: StaffApiContext, result: AssignmentFailure) =>
  apiError(context, API_CODES[result.code], { message: result.message, ...(result.retryAfter ? { retryAfter: result.retryAfter } : {}) });

const readFail = (context: StaffApiContext, status: 400 | 403 | 404 | 500) =>
  apiError(context, status === 400 ? "INVALID_REQUEST" : status === 403 ? "FORBIDDEN" : status === 404 ? "NOT_FOUND" : "INTERNAL");

/** The student row as the API shows it (staff only, including saved per-question answers), snake_case. */
const studentJson = ({ recordId, ...student }: StudentWork) => snakeKeys({ annualStudentRecordId: recordId, ...student });

function intParam(value: string | null, fallback: number, min: number, max: number): number | null {
  if (value === null) return fallback;
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
}

/** GET /api/v1/academies/{academyId}/assignments?state=&limit=&offset= */
export async function assignmentsResponse(context: StaffApiContext, academyId: string, params: URLSearchParams) {
  const state = params.get("state");
  const limit = intParam(params.get("limit"), 50, 1, 100);
  const offset = intParam(params.get("offset"), 0, 0, 100000);
  if (!z.guid().safeParse(academyId).success || limit === null || offset === null
    || (state !== null && !(ASSIGNMENT_STATES as readonly string[]).includes(state))) {
    return apiError(context, "INVALID_REQUEST");
  }
  const result = await listAssignments({ academyId, state: state as (typeof ASSIGNMENT_STATES)[number] | null, limit, offset }, context.authority);
  if (!result.ok) return readFail(context, result.status);
  return apiJson(context, snakeKeys(result.data));
}

/** Resolves an assignment's academy for token clients. Unknown and foreign assignments are both 404. */
export async function withAssignmentAcademy(context: StaffApiContext, assignmentId: string, handler: (academyId: string) => Promise<Response>) {
  const academyId = await assignmentAcademy(assignmentId, context.authority);
  return academyId ? handler(academyId) : apiError(context, "NOT_FOUND");
}

/** GET /api/v1/assignments/{assignmentId} — the staff document plus what the caller may do with it now. */
export async function assignmentResponse(context: StaffApiContext, academyId: string, assignmentId: string) {
  const result = await getAssignment(academyId, assignmentId, context.authority);
  if (!result.ok) return readFail(context, result.status);
  const assignment = result.data;
  // Mirrors the database's marking checks so clients never derive permission themselves.
  const markable = assignment.ready && assignment.yearOpen && assignment.state !== "archived";
  // Key corrections and exclusions: managers, once work has begun (the database rechecks the live role).
  const [member, codesEnabled] = await Promise.all([
    academyMember(academyId, context.authority),
    studentCodesEnabled(academyId, context.authority),
  ]);
  const correct = member !== null && assignmentPermissions(member.role, assignment).correct;
  return apiJson(context, snakeKeys({
    ...assignment,
    studentCodesEnabled: codesEnabled,
    actions: { mark: markable, recordWork: markable && assignment.state === "active", announce: markable, correct },
  }));
}

const FILTERS = ["all", "not_received", "needs_marking", "marked", "unpublished"] as const;

/** GET /api/v1/assignments/{assignmentId}/marks?filter=&search=&limit=&offset= */
export async function marksResponse(context: StaffApiContext, academyId: string, assignmentId: string, params: URLSearchParams) {
  const filter = params.get("filter") ?? "all";
  const search = params.get("search");
  const limit = intParam(params.get("limit"), 200, 1, 1000);
  const offset = intParam(params.get("offset"), 0, 0, 100000);
  if (limit === null || offset === null || !(FILTERS as readonly string[]).includes(filter) || (search?.length ?? 0) > 100) {
    return apiError(context, "INVALID_REQUEST");
  }
  const result = await listMarks({ academyId, assignmentId, filter: filter as (typeof FILTERS)[number], limit, offset, search }, context.authority);
  if (!result.ok) return readFail(context, result.status);
  return apiJson(context, { total: result.data.total, students: result.data.students.map(studentJson) });
}

/** The required `Idempotency-Key` header (a UUID created per action and reused on retry), or null. */
function idempotencyKey(request: Request) {
  const value = request.headers.get("idempotency-key")?.trim() ?? "";
  return z.guid().safeParse(value).success ? value : null;
}

/**
 * Exactly one identifier: `student_id` (the academy-local student code, resolved by the database in
 * the same transaction) or `annual_student_record_id` (permanent UUID, independent of codes).
 */
const patchBody = z.object({
  student_id: z.string().max(40).optional(),
  annual_student_record_id: z.guid().optional(),
  /** With student_id: the student the code was resolved to; the save fails if the code now names someone else. */
  expected_annual_student_record_id: z.guid().optional(),
  expected_version: z.number().int().min(1),
  marks: z.array(z.object({
    part_id: z.guid(), score: z.string().max(10).nullable(), excused_reason: z.string().trim().min(1).max(500).optional(),
  }).strict()).max(50).default([]),
  /** Per-question entry: a choice (null = explicitly unanswered), a decimal mark, or clear (not entered). */
  answers: z.array(z.union([
    z.object({ question_id: z.guid(), choice_id: z.guid().nullable() }).strict(),
    z.object({ question_id: z.guid(), score: z.string().max(10) }).strict(),
    z.object({ question_id: z.guid(), clear: z.literal(true) }).strict(),
  ])).max(1000).default([]),
  feedback: z.string().max(5000).optional(),
}).strict()
  .refine((body) => (body.student_id === undefined) !== (body.annual_student_record_id === undefined))
  .refine((body) => body.expected_annual_student_record_id === undefined || body.student_id !== undefined)
  .refine((body) => body.student_id === undefined || normalizeStudentCode(body.student_id) !== null)
  .refine((body) => body.marks.length > 0 || body.answers.length > 0 || body.feedback !== undefined);

/** PATCH /api/v1/assignments/{assignmentId}/marks — save one student's answers, part marks and/or feedback. */
export async function patchMarksResponse(context: StaffApiContext, request: Request, academyId: string, assignmentId: string) {
  const key = idempotencyKey(request);
  if (!key) return apiError(context, "INVALID_REQUEST", { message: "Send an Idempotency-Key header containing a UUID; reuse it when retrying." });
  const body = patchBody.safeParse(await readJson(request));
  if (!body.success) {
    return apiError(context, "INVALID_REQUEST", { message: "Send exactly one of student_id (a student code) or annual_student_record_id, an expected_version, and answers, marks or feedback." });
  }
  const { student_id: code, annual_student_record_id: recordId, expected_annual_student_record_id: expectedRecordId, expected_version: expectedVersion, marks, answers, feedback } = body.data;
  const result = await saveMarks({
    academyId, assignmentId, recordId: recordId ?? null, code: code ?? null, expectedRecordId: expectedRecordId ?? null, expectedVersion, key, feedback,
    marks: marks.map((mark) => ({ partId: mark.part_id, score: mark.score, ...(mark.excused_reason ? { excusedReason: mark.excused_reason } : {}) })),
    answers: answers.map((answer) => "clear" in answer ? { questionId: answer.question_id, clear: true as const }
      : "score" in answer ? { questionId: answer.question_id, score: answer.score } : { questionId: answer.question_id, choiceId: answer.choice_id }),
  }, context.authority);
  if (!result.ok) return fail(context, result);
  if (result.outcome === "conflict") return apiError(context, "MARKS_CONFLICT", { details: { current: studentJson(result.student) } });
  return apiJson(context, { outcome: result.outcome, student: studentJson(result.student), work_recorded: result.workRecorded, replayed: result.replayed });
}

const resolutionBody = z.object({ student_id: z.string().max(40) }).strict().refine((body) => normalizeStudentCode(body.student_id) !== null);

/** POST /api/v1/assignments/{assignmentId}/student-resolution — identify a recipient from a typed or scanned code. */
export async function resolutionResponse(context: StaffApiContext, request: Request, academyId: string, assignmentId: string) {
  const body = resolutionBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST", { message: "Send student_id: a student code string." });
  const result = await resolveStudent({ academyId, assignmentId, code: body.data.student_id }, context.authority);
  if (!result.ok) return fail(context, result);
  return apiJson(context, { student: studentJson(result.student) });
}

const publicationBody = z.object({
  items: z.array(z.object({ annual_student_record_id: z.guid(), expected_version: z.number().int().min(1) }).strict()).min(1).max(500)
    .refine((items) => new Set(items.map((item) => item.annual_student_record_id)).size === items.length),
}).strict();

/**
 * POST /api/v1/assignments/{assignmentId}/results/publications — announce the selected students' complete
 * results, all or nothing. A rejected selection announces nobody and lists each failing student.
 */
export async function publicationResponse(context: StaffApiContext, request: Request, academyId: string, assignmentId: string) {
  const key = idempotencyKey(request);
  if (!key) return apiError(context, "INVALID_REQUEST", { message: "Send an Idempotency-Key header containing a UUID; reuse it when retrying." });
  const body = publicationBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST", { message: "Send items: 1–500 unique {annual_student_record_id, expected_version}." });
  const result = await publishResults({
    academyId, assignmentId, key, items: body.data.items.map((item) => ({ recordId: item.annual_student_record_id, expectedVersion: item.expected_version })),
  }, context.authority);
  if (!result.ok) return fail(context, result);
  if (result.outcome === "rejected") {
    return apiError(context, "PUBLICATION_REJECTED", {
      details: { failures: result.failures.map((failure) => ({ annual_student_record_id: failure.recordId, reason: failure.reason })) },
    });
  }
  return apiJson(context, {
    outcome: result.outcome, replayed: result.replayed,
    results: result.results.map((item) => ({ annual_student_record_id: item.recordId, outcome: item.outcome, revision: item.revision })),
  });
}

/**
 * GET /api/v1/assignments/{assignmentId}/students/{recordId}/received — a student's accepted online work for
 * review: submitted time, accepted Written Work text by part and the accepted files (id, part, name, size, type).
 * Drafts are never listed. The database checks the live staff role and the academy.
 */
export async function receivedResponse(context: StaffApiContext, academyId: string, assignmentId: string, recordId: string) {
  if (!z.guid().safeParse(recordId).success) return apiError(context, "NOT_FOUND");
  const result = await listReceivedFiles({ academyId, assignmentId, recordId }, context.authority);
  return result.ok ? apiJson(context, snakeKeys(result.data)) : fail(context, result);
}

/**
 * GET /api/v1/assignments/{assignmentId}/received-files/{fileId} — a 60-second private URL for one accepted
 * file (PDF and images open inline; other types download), signed only after the database confirms the caller is
 * active staff and the file belongs to an accepted submission in this academy. Fetch it again when it expires;
 * never store it.
 */
export async function receivedFileResponse(context: StaffApiContext, academyId: string, fileId: string) {
  if (!z.guid().safeParse(fileId).success) return apiError(context, "NOT_FOUND");
  const result = await openReceivedFile({ academyId, fileId }, context.authority);
  if (!result.ok) return fail(context, result);
  const { url, name, mime, expiresIn } = result;
  return apiJson(context, snakeKeys({ url, name, mime, expiresIn }));
}

// ---------------------------------------------------------------------------------------------
// Authoring (the web assignment editor): create, edit and lifecycle, run as the token's user so the
// database keeps the same rules (every staff role prepares; after marking starts or once closed only
// Owner/Head Admin/Admin may save text details; close/reopen/archive are managers' actions).

const draftBody = z.object({
  title: z.string(), instructions: z.string().default(""), audience: z.enum(ASSIGNMENT_AUDIENCES),
  level_id: z.string().nullable().default(null), track_id: z.string().nullable().default(null), group_ids: z.array(z.string()).default([]),
  due_at: z.string().nullable().default(null),
  parts: z.array(z.object({
    id: z.string().optional(), title: z.string(), instructions: z.string().default(""), kind: z.enum(PART_KINDS).nullable(),
    response_mode: z.enum(["typed", "upload"]).optional(), max_score: z.string().default(""),
    questions: z.array(z.object({
      id: z.string().optional(), prompt: z.string().default(""), model_answer: z.string().optional(), max_score: z.string(),
      choices: z.array(z.object({ id: z.string().optional(), label: z.string(), is_correct: z.boolean() }).strict()).default([]),
    }).strict()).default([]),
  }).strict()),
}).strict();

/** The domain draft from a request draft; the domain schema (assignmentDraftSchema) validates it. */
function toAssignmentDraft(body: z.infer<typeof draftBody>): AssignmentDraft {
  return {
    title: body.title, instructions: body.instructions, audience: body.audience, levelId: body.level_id, trackId: body.track_id,
    groupIds: body.group_ids, dueAt: body.due_at,
    parts: body.parts.map((part) => ({
      ...(part.id ? { id: part.id } : {}), title: part.title, instructions: part.instructions, kind: part.kind,
      ...(part.response_mode ? { responseMode: part.response_mode } : {}), maxScore: part.max_score,
      questions: part.questions.map((question) => ({
        ...(question.id ? { id: question.id } : {}), prompt: question.prompt, maxScore: question.max_score,
        ...(question.model_answer !== undefined ? { modelAnswer: question.model_answer } : {}),
        choices: question.choices.map((choice) => ({ ...(choice.id ? { id: choice.id } : {}), label: choice.label, isCorrect: choice.is_correct })),
      })),
    })),
  };
}

function assignmentAnswer(context: StaffApiContext, result: AssignmentResult, status = 200) {
  if (!result.ok) return fail(context, result);
  return apiJson(context, snakeKeys(result.assignment), status);
}

const createBody = z.object({ assignment_id: z.guid(), academic_year_id: z.guid(), draft: draftBody }).strict();

/**
 * POST /api/v1/academies/{academyId}/assignments — create an active assignment (no content or due date needed) with
 * the client's `assignment_id`, generated per create and reused on retry: only the create RPC can authorize a replay.
 */
export async function createAssignmentResponse(context: StaffApiContext, request: Request, academyId: string) {
  const body = createBody.safeParse(await readJson(request));
  if (!z.guid().safeParse(academyId).success || !body.success) return apiError(context, "INVALID_REQUEST", { message: "Send assignment_id, academic_year_id and a draft." });
  const result = await createAssignment({ academyId, academicYearId: body.data.academic_year_id, assignmentId: body.data.assignment_id, draft: toAssignmentDraft(body.data.draft) }, context.authority);
  return assignmentAnswer(context, result, 201);
}

const updateBody = z.object({ expected_version: z.number().int().min(1), draft: draftBody }).strict();

/** PATCH /api/v1/assignments/{assignmentId} — save an edit against `expected_version` (ASSIGNMENT_CONFLICT when stale). */
export async function updateAssignmentResponse(context: StaffApiContext, request: Request, academyId: string, assignmentId: string) {
  const body = updateBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST", { message: "Send expected_version and a draft." });
  return assignmentAnswer(context, await updateAssignment({ academyId, assignmentId, expectedVersion: body.data.expected_version, draft: toAssignmentDraft(body.data.draft) }, context.authority));
}

const stateBody = z.object({ expected_version: z.number().int().min(1), action: z.enum(ASSIGNMENT_ACTIONS) }).strict();

/** POST /api/v1/assignments/{assignmentId}/state — managers close, reopen or archive against the version read. */
export async function assignmentStateResponse(context: StaffApiContext, request: Request, academyId: string, assignmentId: string) {
  const body = stateBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST", { message: "Send expected_version and action: close, reopen or archive." });
  return assignmentAnswer(context, await changeAssignmentState({ academyId, assignmentId, expectedVersion: body.data.expected_version, action: body.data.action }, context.authority));
}

// ---------------------------------------------------------------------------------------------
// Scoring corrections (Owner/Head Admin/Admin, once work has begun) and per-student work status.

const correctionBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("key"), question_id: z.guid(), choice_id: z.guid(), expected_scoring_revision: z.number().int().min(1) }).strict(),
  z.object({ kind: z.literal("exclusion"), question_id: z.guid(), expected_scoring_revision: z.number().int().min(1) }).strict(),
]);

/**
 * POST /api/v1/assignments/{assignmentId}/corrections — correct a choice question's answer key or exclude a question,
 * against the scoring revision reviewed (ASSIGNMENT_CONFLICT when it changed). The database recalculates results
 * privately: announced results stay official until staff announce the corrections. Never edits structure.
 */
export async function correctionResponse(context: StaffApiContext, request: Request, academyId: string, assignmentId: string) {
  const key = idempotencyKey(request);
  if (!key) return apiError(context, "INVALID_REQUEST", { message: "Send an Idempotency-Key header containing a UUID; reuse it when retrying." });
  const body = correctionBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST", { message: "Send kind (key with choice_id, or exclusion), question_id and expected_scoring_revision." });
  const value = body.data;
  return assignmentAnswer(context, await correctScoring({
    academyId, assignmentId, questionId: value.question_id, expectedScoringRevision: value.expected_scoring_revision, key,
    ...(value.kind === "key" ? { choiceId: value.choice_id } : {}),
  }, context.authority));
}

const workBody = z.object({
  expected_version: z.number().int().min(1), status: z.enum(WORK_STATUSES),
  received_at: z.iso.datetime({ offset: true }).nullable().default(null), note: z.string().max(500).default(""),
}).strict();

/**
 * POST /api/v1/assignments/{assignmentId}/students/{recordId}/work — record one student's work status (received,
 * late, missing, excused or not received) against the version read. A stale version answers MARKS_CONFLICT with the
 * current row. Closed assignments accept no newly received work; missing/excused need the student's marks cleared.
 */
export async function workResponse(context: StaffApiContext, request: Request, academyId: string, assignmentId: string, recordId: string) {
  const body = workBody.safeParse(await readJson(request));
  if (!body.success || !z.guid().safeParse(recordId).success) return apiError(context, "INVALID_REQUEST", { message: "Send expected_version and status, with optional received_at and note." });
  const { expected_version: expectedVersion, status, received_at: receivedAt, note } = body.data;
  const result = await recordWork({ academyId, assignmentId, recordId, expectedVersion, status, receivedAt, note }, context.authority);
  if (!result.ok) return fail(context, result);
  if (result.outcome === "conflict") return apiError(context, "MARKS_CONFLICT", { details: { current: studentJson(result.student) } });
  return apiJson(context, { outcome: result.outcome, student: studentJson(result.student) });
}
