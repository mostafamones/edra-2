import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withStudentApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson, type ApiErrorCode } from "@/lib/api/http";
import {
  assignmentStorageAdmin, cleanupWorkFiles, finishWorkUpload, getMyAssignment, listMyAssignments, runAssignmentCommand, signWorkImages,
  startWorkUpload, STUDENT_IMAGE_URL_SECONDS, type StudentAssignmentErrorCode, type StudentAssignmentFailure,
} from "@/modules/assignments/server";
import { listMyExams, STUDENT_EXAM_PAGE_SIZE } from "@/modules/exams/server";

import { connectedAcademy } from "./v1";

/**
 * Student assignments and exam list for native clients, documented in docs/api/student-work.md:
 *
 * - GET …/work?page=: one page of the caller's assignments and exams
 * - GET …/assignments/{assignmentId}: assignment metadata and action state (no draft side effect)
 * - POST …/assignments/{assignmentId}/commands: claim/takeover, renew, read, save, file register/finish/remove, submit
 * - POST …/assignments/{assignmentId}/images: short-lived question image URLs for the current editor
 *
 * Every operation runs as the bearer (student accounts only) through the same student assignment and exam
 * operations as the cookie portal, after the connected-academy check. The database derives the record and rechecks
 * audience, closure, entitlement, locks and the editor claim. Bodies and responses keep the portal's camelCase data;
 * storage paths, staff material and service credentials never leave the server.
 */

const READ = "GET, OPTIONS";
const COMMAND = "POST, OPTIONS";
const guid = z.guid();

type Params = { academyId: string; assignmentId?: string };

/** How each student assignment failure is answered. Domain refusals share one code with the reason in details. */
const FAILURES: Partial<Record<StudentAssignmentErrorCode, ApiErrorCode>> = {
  validation: "INVALID_REQUEST",
  forbidden: "UNAUTHENTICATED",
  not_found: "NOT_FOUND",
  student_unavailable: "LEARNING_UNAVAILABLE",
  idempotency_conflict: "IDEMPOTENCY_CONFLICT",
  throttled: "THROTTLED",
  unavailable: "SERVICE_UNAVAILABLE",
};

function failure(context: StaffApiContext, result: StudentAssignmentFailure) {
  const code = FAILURES[result.code];
  if (code === "LEARNING_UNAVAILABLE") return apiError(context, code, { details: { reason: "unavailable" } });
  if (code === "THROTTLED") return apiError(context, code, { retryAfter: 60 });
  if (code) return apiError(context, code);
  return apiError(context, "ASSIGNMENT_REFUSED", { message: result.message, details: { reason: result.code } });
}

/** The connected academy and a well-formed assignment id, or the response refusing them. */
async function assignmentScope(context: StaffApiContext, params: Params): Promise<Response | null> {
  const academy = await connectedAcademy(context, params.academyId);
  if (academy instanceof Response) return academy;
  return params.assignmentId === undefined || guid.safeParse(params.assignmentId).success ? null : apiError(context, "NOT_FOUND");
}

const pageParam = z.coerce.number().int().min(1).max(4000);

/**
 * GET /api/v1/student/academies/{academyId}/work?page=1 — the caller's assignments (25 per page) and exams (20 per page)
 * of one academy. `hasMore` is true when either list continues.
 */
export const work = {
  GET: (request: Request, params: { academyId: string }) => withStudentApi(request, READ, "read", async (context) => {
    const raw = new URL(request.url).searchParams.get("page");
    const page = pageParam.safeParse(raw ?? "1");
    if (!page.success) return apiError(context, "INVALID_REQUEST");
    const refused = await assignmentScope(context, params);
    if (refused) return refused;
    const [assignments, exams] = await Promise.all([
      listMyAssignments({ academyId: params.academyId, page: page.data, search: "" }, context.authority),
      listMyExams({ academyId: params.academyId, page: page.data }, context.authority),
    ]);
    if (!assignments.ok) return failure(context, assignments);
    if (!exams.ok) {
      if (exams.code === "student_link_unavailable" || exams.code === "year_unavailable") return apiError(context, "LEARNING_UNAVAILABLE", { details: { reason: "unavailable" } });
      if (exams.code === "throttled") return apiError(context, "THROTTLED", { retryAfter: exams.retryAfter ?? 60 });
      if (exams.code === "forbidden") return apiError(context, "UNAUTHENTICATED");
      if (exams.code === "validation") return apiError(context, "INVALID_REQUEST");
      return apiError(context, "SERVICE_UNAVAILABLE");
    }
    return apiJson(context, {
      assignments: assignments.data.items,
      exams: exams.data.items,
      hasMore: assignments.data.hasMore || exams.data.total > page.data * STUDENT_EXAM_PAGE_SIZE,
    });
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};

/** GET /api/v1/student/academies/{academyId}/assignments/{assignmentId} — metadata and action state; never claims or creates a draft. */
export const assignment = {
  GET: (request: Request, params: { academyId: string; assignmentId: string }) => withStudentApi(request, READ, "read", async (context) => {
    const refused = await assignmentScope(context, params);
    if (refused) return refused;
    const result = await getMyAssignment({ academyId: params.academyId, assignmentId: params.assignmentId }, context.authority);
    return result.ok ? apiJson(context, result.data) : failure(context, result);
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};

const STORAGE_OPERATIONS = new Set(["register", "finish"]);

/**
 * POST /api/v1/student/academies/{academyId}/assignments/{assignmentId}/commands — one editor command. The body is the
 * portal's command without the path ids; `key` makes writes replay exactly on retry.
 */
export const commands = {
  POST: (request: Request, params: { academyId: string; assignmentId: string }) => withStudentApi(request, COMMAND, "write", async (context) => {
    const refused = await assignmentScope(context, params);
    if (refused) return refused;
    const body = await readJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body) || "academyId" in body || "assignmentId" in body) return apiError(context, "INVALID_REQUEST");
    const operation = (body as { operation?: unknown }).operation;
    const command = { ...body, academyId: params.academyId, assignmentId: params.assignmentId };
    if (typeof operation === "string" && STORAGE_OPERATIONS.has(operation) && !assignmentStorageAdmin()) return apiError(context, "SERVICE_UNAVAILABLE", { details: { reason: "storage" } });
    const result = operation === "register" ? await startWorkUpload(command, context.authority)
      : operation === "finish" ? await finishWorkUpload(command, context.authority)
        : await runAssignmentCommand(command, context.authority);
    if (!result.ok) return failure(context, result);
    // Removed drafts and abandoned uploads are deleted after the command, as in the portal.
    if (operation === "submit" || operation === "remove" || operation === "mode") await cleanupWorkFiles(params.academyId, params.assignmentId, context.authority);
    return apiJson(context, result.data);
  }),
  OPTIONS: (request: Request) => preflight(request, COMMAND),
};

const imagesBody = z.object({ token: z.guid(), imageIds: z.array(z.guid()).min(1).max(20) }).strict();

/** POST /api/v1/student/academies/{academyId}/assignments/{assignmentId}/images — signs question images of the current editing document. */
export const images = {
  POST: (request: Request, params: { academyId: string; assignmentId: string }) => withStudentApi(request, COMMAND, "write", async (context) => {
    const refused = await assignmentScope(context, params);
    if (refused) return refused;
    const body = imagesBody.safeParse(await readJson(request));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    if (!assignmentStorageAdmin()) return apiError(context, "SERVICE_UNAVAILABLE", { details: { reason: "storage" } });
    const issuedAt = Date.now();
    const result = await signWorkImages({ academyId: params.academyId, assignmentId: params.assignmentId, ...body.data }, context.authority);
    if (!result.ok) return failure(context, result);
    // `issuedAt` lets clients time the lifetime on their own clock instead of comparing clocks.
    return apiJson(context, {
      urls: result.data,
      issuedAt: new Date(issuedAt).toISOString(),
      expiresAt: new Date(issuedAt + STUDENT_IMAGE_URL_SECONDS * 1000).toISOString(),
    });
  }),
  OPTIONS: (request: Request) => preflight(request, COMMAND),
};
