import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withStudentApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson, type ApiErrorCode } from "@/lib/api/http";
import {
  examUploadStorage, finishExamUpload, listExamUploads, removeExamUpload, startExamUpload, type ExamUploadErrorCode, type ExamUploadFailure,
} from "@/modules/exams/uploads/server";

import { connectedAcademy } from "./v1";

/**
 * POST /api/v1/student/academies/{academyId}/exams/{examId}/uploads — exam Written Work files for native clients,
 * documented in docs/api/student-exam-uploads.md. One operation per request:
 *
 * - list:     { operation, token, generation }                                   -> { files }
 * - register: { operation, token, generation, key, partId, name, mime, size }    -> { fileId, url }  (PUT the bytes to url)
 * - finish:   { operation, token, generation, fileId }                           -> { file }
 * - remove:   { operation, token, generation, fileId }                           -> { fileId }
 *
 * Runs as the verified bearer (student accounts only) through the same operations as the cookie portal, after the
 * connected-academy check. Storage paths and the service credential never leave the server.
 */

const COMMAND = "POST, OPTIONS";
type Params = { academyId: string; examId: string };

const FIELDS = {
  list: ["token", "generation"],
  register: ["token", "generation", "key", "partId", "name", "mime", "size"],
  finish: ["token", "generation", "fileId"],
  remove: ["token", "generation", "fileId"],
} as const;
type Operation = keyof typeof FIELDS;
const isOperation = (value: unknown): value is Operation => typeof value === "string" && Object.hasOwn(FIELDS, value);

const FAILURES: Partial<Record<ExamUploadErrorCode, ApiErrorCode>> = {
  validation: "INVALID_REQUEST",
  forbidden: "UNAUTHENTICATED",
  not_found: "NOT_FOUND",
  student_link_unavailable: "LEARNING_UNAVAILABLE",
  year_unavailable: "LEARNING_UNAVAILABLE",
  idempotency_conflict: "IDEMPOTENCY_CONFLICT",
  throttled: "THROTTLED",
  unavailable: "SERVICE_UNAVAILABLE",
};

function failure(context: StaffApiContext, result: ExamUploadFailure) {
  const code = FAILURES[result.code];
  if (code === "LEARNING_UNAVAILABLE") return apiError(context, code, { details: { reason: "unavailable" } });
  if (code === "THROTTLED") return apiError(context, code, { retryAfter: result.retryAfter ?? 60 });
  if (code) return apiError(context, code);
  return apiError(context, "EXAM_REFUSED", { message: result.message, details: { reason: result.code } });
}

export const uploads = {
  POST: (request: Request, params: Params) => withStudentApi(request, COMMAND, "write", async (context) => {
    const academy = await connectedAcademy(context, params.academyId);
    if (academy instanceof Response) return academy;
    if (!z.guid().safeParse(params.examId).success) return apiError(context, "NOT_FOUND");
    const body = await readJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) return apiError(context, "INVALID_REQUEST");
    const fields = body as Record<string, unknown>;
    if (!isOperation(fields.operation)) return apiError(context, "INVALID_REQUEST");
    const operation = fields.operation;
    const allowed = new Set<string>(["operation", ...FIELDS[operation]]);
    if (Object.keys(fields).some((field) => !allowed.has(field))) return apiError(context, "INVALID_REQUEST");
    if ((operation === "register" || operation === "finish") && !examUploadStorage()) {
      return apiError(context, "SERVICE_UNAVAILABLE", { details: { reason: "storage" } });
    }
    const input = Object.fromEntries(Object.entries(fields).filter(([field]) => field !== "operation"));
    Object.assign(input, { academyId: params.academyId, examId: params.examId });
    const authority = context.authority;
    const result = operation === "list" ? await listExamUploads(input, authority)
      : operation === "register" ? await startExamUpload(input, authority)
        : operation === "finish" ? await finishExamUpload(input, authority)
          : await removeExamUpload(input, authority);
    return result.ok ? apiJson(context, result.data) : failure(context, result);
  }),
  OPTIONS: (request: Request) => preflight(request, COMMAND),
};
