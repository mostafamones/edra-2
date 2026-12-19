import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withStudentApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson, type ApiErrorCode } from "@/lib/api/http";
import {
  claimMyExamEditor, enterMyExam, examImageStorageReady, getMyExamAnswering, getMyExamOverview, getMyExamReview, recordMyExamDeparture,
  releaseMyExamEditor, renewMyExamEditor, saveMyExamAnswers, signMyExamImages, signMyExamReviewImages, STUDENT_EXAM_IMAGE_URL_SECONDS,
  submitMyExam, type StudentExamErrorCode, type StudentExamFailure,
} from "@/modules/exams/server";

import { connectedAcademy } from "./v1";

/**
 * Student exams for native clients, documented in docs/api/student-exams.md:
 *
 * - GET …/exams/{examId}: overview (no attempt, claim or deadline side effect)
 * - POST …/exams/{examId}/commands: enter, claim, renew, read, save, submit, departure, release
 * - POST …/exams/{examId}/images: short-lived question image URLs for the current editor
 * - GET …/exams/{examId}/review: gated read-only review
 * - POST …/exams/{examId}/review/images: short-lived image URLs for the qualified review
 *
 * Every operation runs as the verified bearer (student accounts only) through the same student exam operations as the
 * cookie portal, after the connected-academy check. The database derives the record and rechecks authority, the
 * attempt, the editor claim and review qualification. Success bodies are the portal's camelCase data without the
 * internal `ok` flag; storage paths, keys, marks and credentials never leave the server.
 */

const READ = "GET, OPTIONS";
const COMMAND = "POST, OPTIONS";
const guid = z.guid();

type Params = { academyId: string; examId: string };

/** How each student exam failure is answered. Domain refusals share one code with the reason in details. */
const FAILURES: Partial<Record<StudentExamErrorCode, ApiErrorCode>> = {
  validation: "INVALID_REQUEST",
  forbidden: "UNAUTHENTICATED",
  not_found: "NOT_FOUND",
  student_link_unavailable: "LEARNING_UNAVAILABLE",
  year_unavailable: "LEARNING_UNAVAILABLE",
  idempotency_conflict: "IDEMPOTENCY_CONFLICT",
  throttled: "THROTTLED",
  unavailable: "SERVICE_UNAVAILABLE",
};

function failure(context: StaffApiContext, result: StudentExamFailure) {
  const code = FAILURES[result.code];
  if (code === "LEARNING_UNAVAILABLE") return apiError(context, code, { details: { reason: "unavailable" } });
  if (code === "THROTTLED") return apiError(context, code, { retryAfter: result.retryAfter ?? 60 });
  if (code) return apiError(context, code);
  return apiError(context, "EXAM_REFUSED", { message: result.message, details: { reason: result.code } });
}

/** The shared outcome without the internal `ok` flag. */
function withoutOk<T extends { ok: true }>(result: T): Omit<T, "ok"> {
  const body: Partial<T> = { ...result };
  delete body.ok;
  return body as Omit<T, "ok">;
}

/** The success body: the shared outcome without the internal `ok` flag. */
function outcome(context: StaffApiContext, result: { ok: true } & object) {
  return apiJson(context, withoutOk(result));
}

/** The connected academy and a well-formed exam id, or the response refusing them. */
async function examScope(context: StaffApiContext, params: Params): Promise<Response | null> {
  const academy = await connectedAcademy(context, params.academyId);
  if (academy instanceof Response) return academy;
  return guid.safeParse(params.examId).success ? null : apiError(context, "NOT_FOUND");
}

/** A JSON object body without path ids, or null. */
async function commandBody(request: Request): Promise<Record<string, unknown> | null> {
  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body) || "academyId" in body || "examId" in body) return null;
  return body as Record<string, unknown>;
}

/** GET /api/v1/student/academies/{academyId}/exams/{examId} — the overview; never starts an attempt or claims the editor. */
export const exam = {
  GET: (request: Request, params: Params) => withStudentApi(request, READ, "read", async (context) => {
    const refused = await examScope(context, params);
    if (refused) return refused;
    const result = await getMyExamOverview({ academyId: params.academyId, examId: params.examId }, context.authority);
    return result.ok ? apiJson(context, result.data) : failure(context, result);
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};

/** The fields each operation accepts besides `operation`. Values are validated by the shared operation. */
const FIELDS = {
  enter: ["token"],
  claim: ["token"],
  renew: ["token"],
  read: ["token"],
  release: ["token"],
  save: ["token", "generation", "expectedVersion", "key", "answers"],
  submit: ["token", "generation", "expectedVersion", "key"],
  departure: ["token", "generation", "eventId", "questionId"],
} as const;

type Operation = keyof typeof FIELDS;

function isOperation(value: unknown): value is Operation {
  return typeof value === "string" && Object.hasOwn(FIELDS, value);
}

/**
 * POST /api/v1/student/academies/{academyId}/exams/{examId}/commands — one attempt/editor command. The body is the
 * portal's command input without the path ids; `key` and `eventId` make writes replay exactly on retry.
 */
export const commands = {
  POST: (request: Request, params: Params) => withStudentApi(request, COMMAND, "write", async (context) => {
    const refused = await examScope(context, params);
    if (refused) return refused;
    const body = await commandBody(request);
    if (!body || !isOperation(body.operation)) return apiError(context, "INVALID_REQUEST");
    const operation = body.operation;
    const allowed = new Set<string>(["operation", ...FIELDS[operation]]);
    if (Object.keys(body).some((field) => !allowed.has(field))) return apiError(context, "INVALID_REQUEST");
    const input = { ...body, academyId: params.academyId, examId: params.examId } as never;
    const authority = context.authority;
    const result = operation === "enter" ? await enterMyExam(input, authority)
      : operation === "claim" ? await claimMyExamEditor(input, authority)
        : operation === "renew" ? await renewMyExamEditor(input, authority)
          : operation === "read" ? await getMyExamAnswering(input, authority)
            : operation === "release" ? await releaseMyExamEditor(input, authority)
              : operation === "save" ? await saveMyExamAnswers(input, authority)
                : operation === "submit" ? await submitMyExam(input, authority)
                  : await recordMyExamDeparture(input, authority);
    return result.ok ? outcome(context, result) : failure(context, result);
  }),
  OPTIONS: (request: Request) => preflight(request, COMMAND),
};

const imageIds = z.array(z.guid()).min(1).max(20);
const imagesBody = z.object({ token: z.string().regex(/^[0-9a-f]{64}$/), imageIds }).strict();
const reviewImagesBody = z.object({ imageIds }).strict();

/** The image outcome with server issue and expiry times, so clients time the lifetime on their own clock. */
function imageOutcome(context: StaffApiContext, result: { ok: true; kind: string }, issuedAt: number) {
  if (result.kind !== "urls") return outcome(context, result);
  return apiJson(context, {
    ...withoutOk(result),
    issuedAt: new Date(issuedAt).toISOString(),
    expiresAt: new Date(issuedAt + STUDENT_EXAM_IMAGE_URL_SECONDS * 1000).toISOString(),
  });
}

/** POST /api/v1/student/academies/{academyId}/exams/{examId}/images — signs question images of the current editor's document. */
export const images = {
  POST: (request: Request, params: Params) => withStudentApi(request, COMMAND, "write", async (context) => {
    const refused = await examScope(context, params);
    if (refused) return refused;
    const body = imagesBody.safeParse(await readJson(request));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    if (!examImageStorageReady()) return apiError(context, "SERVICE_UNAVAILABLE", { details: { reason: "storage" } });
    const issuedAt = Date.now();
    const result = await signMyExamImages({ academyId: params.academyId, examId: params.examId, ...body.data }, context.authority);
    return result.ok ? imageOutcome(context, result, issuedAt) : failure(context, result);
  }),
  OPTIONS: (request: Request) => preflight(request, COMMAND),
};

/** GET /api/v1/student/academies/{academyId}/exams/{examId}/review — status reason, or the qualified read-only review. */
export const review = {
  GET: (request: Request, params: Params) => withStudentApi(request, READ, "read", async (context) => {
    const refused = await examScope(context, params);
    if (refused) return refused;
    const result = await getMyExamReview({ academyId: params.academyId, examId: params.examId }, context.authority);
    return result.ok ? apiJson(context, result.data) : failure(context, result);
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};

/** POST /api/v1/student/academies/{academyId}/exams/{examId}/review/images — signs images of the qualified review. */
export const reviewImages = {
  POST: (request: Request, params: Params) => withStudentApi(request, COMMAND, "write", async (context) => {
    const refused = await examScope(context, params);
    if (refused) return refused;
    const body = reviewImagesBody.safeParse(await readJson(request));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    if (!examImageStorageReady()) return apiError(context, "SERVICE_UNAVAILABLE", { details: { reason: "storage" } });
    const issuedAt = Date.now();
    const result = await signMyExamReviewImages({ academyId: params.academyId, examId: params.examId, ...body.data }, context.authority);
    return result.ok ? imageOutcome(context, result, issuedAt) : failure(context, result);
  }),
  OPTIONS: (request: Request) => preflight(request, COMMAND),
};
