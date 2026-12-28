import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, readJson, snakeKeys, type ApiErrorCode } from "@/lib/api/http";
import { academyMember } from "@/lib/supabase/membership";
import { normalizeStudentCode } from "@/modules/students/contract";
import {
  announceResults, archiveExam, configureAvailability, confirmPhysical, correctKey, createExam, examAcademy, excludeQuestion, getExam, getStudent, listExams, listStudents, resolveStudent, saveMarks,
  savePhysicalDraft, studentCodesEnabled, updateExam,
} from "./data";
import { examPermissions } from "./permissions";
import { EXAM_AUDIENCES, EXAM_PHASES, type ExamDraft, type ExamErrorCode, type ExamFailure, type ExamResult, type ExamStudent, type StudentWorkResult } from "./types";

/**
 * The exams part of the external `/api/v1` contract (snake_case JSON) for staff: reads, plus the
 * marking commands every staff role has on the web (physical answer entry and confirmation, Written
 * Work marks and feedback, result announcement), run as the token's user through the same domain
 * operations, so the database rechecks role, year, archive, window, versions and scoring basis.
 * Preparation (create and edit), the availability window and archive are exposed for the companion
 * with the same rules (managers alone set windows and archive; the database decides). Managers' key
 * corrections and exclusions run through the same domain operations; student operations are not
 * exposed. Documented in
 * docs/api/exams.openapi.yaml.
 */

const readFail = (context: StaffApiContext, status: 400 | 403 | 404 | 500) =>
  apiError(context, status === 400 ? "INVALID_REQUEST" : status === 403 ? "FORBIDDEN" : status === 404 ? "NOT_FOUND" : "INTERNAL");

function intParam(value: string | null, fallback: number, min: number, max: number): number | null {
  if (value === null) return fallback;
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
}

/** GET /api/v1/academies/{academyId}/exams?academic_year_id=&phase=&audience=&search=&limit=&offset= */
export async function examsResponse(context: StaffApiContext, academyId: string, params: URLSearchParams) {
  const year = params.get("academic_year_id");
  const phase = params.get("phase");
  const audience = params.get("audience");
  const search = params.get("search") ?? "";
  const limit = intParam(params.get("limit"), 25, 1, 100);
  const offset = intParam(params.get("offset"), 0, 0, 100000);
  if (!z.guid().safeParse(academyId).success || limit === null || offset === null || search.length > 200
    || (year !== null && !z.guid().safeParse(year).success)
    || (phase !== null && !(EXAM_PHASES as readonly string[]).includes(phase))
    || (audience !== null && !(EXAM_AUDIENCES as readonly string[]).includes(audience))) {
    return apiError(context, "INVALID_REQUEST");
  }
  const result = await listExams({
    academyId, academicYearId: year, search, phase: phase as (typeof EXAM_PHASES)[number] | null,
    audience: audience as (typeof EXAM_AUDIENCES)[number] | null, includeArchived: false, limit, offset,
  }, context.authority);
  if (!result.ok) return readFail(context, result.status);
  return apiJson(context, snakeKeys(result.data));
}

/** Resolves an exam's academy for token clients. Unknown and foreign exams are both 404. */
export async function withExamAcademy(context: StaffApiContext, examId: string, handler: (academyId: string) => Promise<Response>) {
  const academyId = await examAcademy(examId, context.authority);
  return academyId ? handler(academyId) : apiError(context, "NOT_FOUND");
}

/** GET /api/v1/exams/{examId} — the staff document, including the key (staff only), plus what the caller may correct. */
export async function examResponse(context: StaffApiContext, academyId: string, examId: string) {
  const result = await getExam(academyId, examId, context.authority);
  if (!result.ok) return readFail(context, result.status);
  // Key corrections and exclusions: managers, once the structure locks (the database rechecks the live role).
  // Marking actions follow the web's rules: every staff role marks and announces; new work needs an open window.
  const [member, codes] = await Promise.all([academyMember(academyId, context.authority), studentCodesEnabled(academyId, context.authority)]);
  const allowed = member === null ? null : examPermissions(member.role, result.data);
  const actions = { correct: !!allowed?.correct, mark: !!allowed?.mark, recordWork: !!allowed?.enterWork, announce: !!allowed?.mark };
  return apiJson(context, snakeKeys({ ...result.data, studentCodesEnabled: codes, actions }));
}

/** GET /api/v1/exams/{examId}/students — eligible roster and historical participants with work and result state. */
export async function examStudentsResponse(context: StaffApiContext, academyId: string, examId: string) {
  const result = await listStudents(academyId, examId, context.authority);
  if (!result.ok) return readFail(context, result.status);
  return apiJson(context, {
    total: result.data.total,
    students: result.data.students.map(({ recordId, ...student }) => snakeKeys({ annualStudentRecordId: recordId, ...student })),
  });
}

// ---------------------------------------------------------------------------------------------
// Marking commands (every staff role). Each needs an Idempotency-Key header (a UUID created per
// action and reused on retry): it is the database command key, so a repeat answers the first result.

const API_CODES: Partial<Record<ExamErrorCode, ApiErrorCode>> = {
  validation: "INVALID_REQUEST", forbidden: "FORBIDDEN", not_found: "NOT_FOUND", year_unavailable: "YEAR_CLOSED",
  exam_conflict: "EXAM_CONFLICT", stale_basis: "EXAM_CONFLICT", source_conflict: "EXAM_CONFLICT", invalid_score: "INVALID_SCORE",
  idempotency_conflict: "IDEMPOTENCY_CONFLICT", throttled: "THROTTLED", unavailable: "INTERNAL",
};

/** A refused command with the web's message; codes without a dedicated API code are EXAM_REJECTED. */
const commandFail = (context: StaffApiContext, result: ExamFailure) =>
  apiError(context, API_CODES[result.code] ?? "EXAM_REJECTED", { message: result.message, ...(result.retryAfter ? { retryAfter: result.retryAfter } : {}) });

const studentJson = ({ recordId, ...student }: ExamStudent) => snakeKeys({ annualStudentRecordId: recordId, ...student });

function idempotencyKey(request: Request) {
  const value = request.headers.get("idempotency-key")?.trim() ?? "";
  return z.guid().safeParse(value).success ? value : null;
}
const NEEDS_KEY = { message: "Send an Idempotency-Key header containing a UUID; reuse it when retrying." };

/** A student command answer: saved/confirmed, or a 409 carrying the current row to review. */
function studentAnswer(context: StaffApiContext, result: StudentWorkResult) {
  if (!result.ok) return commandFail(context, result);
  if (result.outcome === "conflict" || result.outcome === "source_conflict") {
    return apiError(context, "EXAM_CONFLICT", {
      message: result.outcome === "source_conflict" ? "This student’s work was already accepted from another source. The earlier work stays as history." : "This student’s work changed. Review the latest version and try again.",
      details: { reason: result.outcome, current: studentJson(result.student) },
    });
  }
  return apiJson(context, { outcome: result.outcome, student: studentJson(result.student), replayed: result.replayed });
}

/** GET /api/v1/exams/{examId}/students/{recordId} — one student's row and per-question detail for marking. */
export async function examStudentResponse(context: StaffApiContext, academyId: string, examId: string, recordId: string) {
  const result = await getStudent(academyId, examId, recordId, context.authority);
  if (!result.ok) return readFail(context, result.status);
  return apiJson(context, { student: studentJson(result.data.student), detail: snakeKeys(result.data.detail) });
}

const resolutionBody = z.object({ student_id: z.string().max(40) }).strict().refine((body) => normalizeStudentCode(body.student_id) !== null);
const RESOLUTION_CODES: Partial<Record<ExamErrorCode, ApiErrorCode>> = {
  student_codes_disabled: "STUDENT_CODES_DISABLED", student_code_not_found: "STUDENT_CODE_NOT_FOUND", student_code_retired: "STUDENT_CODE_RETIRED",
  student_code_ambiguous: "STUDENT_CODE_AMBIGUOUS", not_eligible: "NOT_A_RECIPIENT",
};

/**
 * POST /api/v1/exams/{examId}/student-resolution — identify a roster student from a typed or scanned code
 * (read-only, no Idempotency-Key). Answers the same {student, detail} document as the student read.
 */
export async function examResolutionResponse(context: StaffApiContext, request: Request, academyId: string, examId: string) {
  const body = resolutionBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST", { message: "Send student_id: a student code string." });
  const result = await resolveStudent({ academyId, examId, code: body.data.student_id }, context.authority);
  if (!result.ok) {
    const code = RESOLUTION_CODES[result.code];
    return code ? apiError(context, code, { message: result.message }) : commandFail(context, result);
  }
  return apiJson(context, { student: studentJson(result.data.student), detail: snakeKeys(result.data.detail) });
}

const physicalBody = z.object({
  expected_version: z.number().int().min(0),
  answers: z.array(z.object({ question_id: z.guid(), choice_id: z.guid().nullable() }).strict()).max(300)
    .refine((answers) => new Set(answers.map((answer) => answer.question_id)).size === answers.length),
}).strict();

/** PATCH .../students/{recordId}/physical-answers — the whole transcribed physical draft (null choice = blank). Never accepts or announces. */
export async function physicalAnswersResponse(context: StaffApiContext, request: Request, academyId: string, examId: string, recordId: string) {
  const key = idempotencyKey(request);
  if (!key) return apiError(context, "INVALID_REQUEST", NEEDS_KEY);
  const body = physicalBody.safeParse(await readJson(request));
  if (!body.success || !z.guid().safeParse(recordId).success) return apiError(context, "INVALID_REQUEST", { message: "Send expected_version and answers: unique {question_id, choice_id|null}." });
  return studentAnswer(context, await savePhysicalDraft({
    academyId, examId, recordId, expectedVersion: body.data.expected_version, key,
    answers: body.data.answers.map((answer) => ({ questionId: answer.question_id, choiceId: answer.choice_id })),
  }, context.authority));
}

const confirmBody = z.object({ expected_version: z.number().int().min(0) }).strict();

/** POST .../students/{recordId}/confirmation — records received physical work as final unless online work was accepted first. */
export async function confirmationResponse(context: StaffApiContext, request: Request, academyId: string, examId: string, recordId: string) {
  const key = idempotencyKey(request);
  if (!key) return apiError(context, "INVALID_REQUEST", NEEDS_KEY);
  const body = confirmBody.safeParse(await readJson(request));
  if (!body.success || !z.guid().safeParse(recordId).success) return apiError(context, "INVALID_REQUEST", { message: "Send expected_version." });
  return studentAnswer(context, await confirmPhysical({ academyId, examId, recordId, expectedVersion: body.data.expected_version, key }, context.authority));
}

const marksBody = z.object({
  expected_version: z.number().int().min(1),
  marks: z.array(z.object({ question_id: z.guid(), score: z.string().max(10).nullable() }).strict()).max(300).default([])
    .refine((marks) => new Set(marks.map((mark) => mark.question_id)).size === marks.length),
  feedback: z.string().max(5000).optional(),
}).strict().refine((body) => body.marks.length > 0 || body.feedback !== undefined);

/** PATCH .../students/{recordId}/marks — private Written Work marks (decimal strings; null clears, "0" is a mark) and/or feedback. */
export async function examMarksResponse(context: StaffApiContext, request: Request, academyId: string, examId: string, recordId: string) {
  const key = idempotencyKey(request);
  if (!key) return apiError(context, "INVALID_REQUEST", NEEDS_KEY);
  const body = marksBody.safeParse(await readJson(request));
  if (!body.success || !z.guid().safeParse(recordId).success) return apiError(context, "INVALID_REQUEST", { message: "Send expected_version and marks and/or feedback." });
  return studentAnswer(context, await saveMarks({
    academyId, examId, recordId, expectedVersion: body.data.expected_version, key, feedback: body.data.feedback,
    marks: body.data.marks.map((mark) => ({ questionId: mark.question_id, score: mark.score })),
  }, context.authority));
}

const announceBody = z.object({
  expected_scoring_revision: z.number().int().min(1),
  items: z.array(z.object({ annual_student_record_id: z.guid(), expected_version: z.number().int().min(1) }).strict()).min(1).max(500)
    .refine((items) => new Set(items.map((item) => item.annual_student_record_id)).size === items.length),
}).strict();

/**
 * POST /api/v1/exams/{examId}/results/publications — announce the selected students' complete results, all or
 * nothing against the scoring revision reviewed. A rejected selection announces nobody and lists each failure.
 */
export async function examPublicationResponse(context: StaffApiContext, request: Request, academyId: string, examId: string) {
  const key = idempotencyKey(request);
  if (!key) return apiError(context, "INVALID_REQUEST", NEEDS_KEY);
  const body = announceBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST", { message: "Send expected_scoring_revision and items: 1–500 unique {annual_student_record_id, expected_version}." });
  const result = await announceResults({
    academyId, examId, expectedScoringRevision: body.data.expected_scoring_revision, key,
    items: body.data.items.map((item) => ({ recordId: item.annual_student_record_id, expectedVersion: item.expected_version })),
  }, context.authority);
  if (!result.ok) return commandFail(context, result);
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

// ---------------------------------------------------------------------------------------------
// Preparation, availability and archive (the web's exam editor rules; the database rechecks role,
// year, locks and versions). Request drafts are snake_case and become the domain draft as is.

const draftBody = z.object({
  title: z.string(), instructions: z.string().default(""), solution_notes: z.string().default(""),
  audience: z.enum(EXAM_AUDIENCES).nullable(), level_id: z.string().nullable().default(null), track_id: z.string().nullable().default(null),
  group_ids: z.array(z.string()).default([]), time_limit_minutes: z.number().int().nullable().default(null),
  parts: z.array(z.object({
    id: z.string().optional(), title: z.string(), instructions: z.string().default(""), kind: z.string(),
    questions: z.array(z.object({
      id: z.string().optional(), prompt: z.string().default(""), model_answer: z.string().default(""), max_score: z.string(),
      choices: z.array(z.object({ id: z.string().optional(), label: z.string(), is_correct: z.boolean() }).strict()).default([]),
    }).strict()).default([]),
  }).strict()).default([]),
}).strict();

/** The domain draft from a request draft; the domain schema (examDraftSchema) validates it. */
function toDraft(body: z.infer<typeof draftBody>): ExamDraft {
  return {
    title: body.title, instructions: body.instructions, solutionNotes: body.solution_notes, audience: body.audience,
    levelId: body.level_id, trackId: body.track_id, groupIds: body.group_ids, timeLimitMinutes: body.time_limit_minutes,
    parts: body.parts.map((part) => ({
      ...(part.id ? { id: part.id } : {}), title: part.title, instructions: part.instructions, kind: part.kind as ExamDraft["parts"][number]["kind"],
      questions: part.questions.map((question) => ({
        ...(question.id ? { id: question.id } : {}), prompt: question.prompt, modelAnswer: question.model_answer, maxScore: question.max_score,
        choices: question.choices.map((choice) => ({ ...(choice.id ? { id: choice.id } : {}), label: choice.label, isCorrect: choice.is_correct })),
      })),
    })),
  };
}

/** An exam command answer: the exam document, or the refusal with the web's message. */
function examAnswer(context: StaffApiContext, result: ExamResult, status = 200) {
  if (!result.ok) return commandFail(context, result);
  return apiJson(context, snakeKeys(result.exam), status);
}

const createBody = z.object({ exam_id: z.guid(), academic_year_id: z.guid(), draft: draftBody }).strict();

/**
 * POST /api/v1/academies/{academyId}/exams — create an exam (preparation may be incomplete) with the client's
 * `exam_id`, generated per create and reused on retry: only the create RPC can authorize a replay.
 */
export async function createExamResponse(context: StaffApiContext, request: Request, academyId: string) {
  const body = createBody.safeParse(await readJson(request));
  if (!z.guid().safeParse(academyId).success || !body.success) return apiError(context, "INVALID_REQUEST", { message: "Send exam_id, academic_year_id and a draft." });
  const result = await createExam({ academyId, academicYearId: body.data.academic_year_id, examId: body.data.exam_id, draft: toDraft(body.data.draft) }, context.authority);
  return examAnswer(context, result, 201);
}

const updateBody = z.object({
  expected_version: z.number().int().min(1), draft: draftBody,
  availability: z.object({ opens_at: z.string().nullable(), closes_at: z.string().nullable() }).strict().optional(),
}).strict();

/**
 * PATCH /api/v1/exams/{examId} — save preparation against `expected_version` (EXAM_CONFLICT when stale). With
 * `availability` (managers) the window is saved in the same transaction. Target and timer lock once work starts;
 * the structure locks once answers or marks exist (EXAM_REJECTED with the web message).
 */
export async function updateExamResponse(context: StaffApiContext, request: Request, academyId: string, examId: string) {
  const body = updateBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST", { message: "Send expected_version and a draft." });
  const { expected_version: expectedVersion, draft, availability } = body.data;
  return examAnswer(context, await updateExam({
    academyId, examId, expectedVersion, draft: toDraft(draft),
    ...(availability ? { availability: { opensAt: availability.opens_at, closesAt: availability.closes_at } } : {}),
  }, context.authority));
}

const availabilityBody = z.object({ expected_version: z.number().int().min(1), opens_at: z.string().nullable(), closes_at: z.string().nullable() }).strict();

/** POST /api/v1/exams/{examId}/availability — managers set the opening and scheduled closing times (UTC instants), or clear an unopened window. */
export async function availabilityResponse(context: StaffApiContext, request: Request, academyId: string, examId: string) {
  const body = availabilityBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST", { message: "Send expected_version, opens_at and closes_at (both or neither)." });
  return examAnswer(context, await configureAvailability({
    academyId, examId, expectedVersion: body.data.expected_version, opensAt: body.data.opens_at, closesAt: body.data.closes_at,
  }, context.authority));
}

const archiveBody = z.object({ expected_version: z.number().int().min(1) }).strict();

/** POST /api/v1/exams/{examId}/archive — managers archive once no attempt is running; work and history stay. */
export async function archiveResponse(context: StaffApiContext, request: Request, academyId: string, examId: string) {
  const body = archiveBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST", { message: "Send expected_version." });
  return examAnswer(context, await archiveExam({ academyId, examId, expectedVersion: body.data.expected_version }, context.authority));
}

// ---------------------------------------------------------------------------------------------
// Scoring corrections (Owner/Head Admin/Admin, after the structure locks).

const correctionBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("key"), question_id: z.guid(), choice_id: z.guid(), expected_scoring_revision: z.number().int().min(1) }).strict(),
  z.object({ kind: z.literal("exclusion"), question_id: z.guid(), expected_scoring_revision: z.number().int().min(1) }).strict(),
]);

/**
 * POST /api/v1/exams/{examId}/corrections — correct a Question Sheet answer key or exclude a question against the
 * scoring revision reviewed (EXAM_CONFLICT when it changed). Results recalculate privately; announced results stay
 * official until staff announce the corrections. Excluding the last scored question is refused. Never edits structure.
 */
export async function examCorrectionResponse(context: StaffApiContext, request: Request, academyId: string, examId: string) {
  const key = idempotencyKey(request);
  if (!key) return apiError(context, "INVALID_REQUEST", NEEDS_KEY);
  const body = correctionBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST", { message: "Send kind (key with choice_id, or exclusion), question_id and expected_scoring_revision." });
  const value = body.data;
  const base = { academyId, examId, questionId: value.question_id, expectedScoringRevision: value.expected_scoring_revision, key };
  return examAnswer(context, value.kind === "key"
    ? await correctKey({ ...base, choiceId: value.choice_id }, context.authority)
    : await excludeQuestion(base, context.authority));
}
