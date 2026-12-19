import "@tanstack/react-start/server-only";
import { withStaffApi } from "@/lib/api/handler";
import { preflight } from "@/lib/api/http";
import { assignmentResponse, assignmentStateResponse, correctionResponse, updateAssignmentResponse, withAssignmentAcademy, workResponse } from "@/modules/assignments/server";

const METHODS = "GET, PATCH, OPTIONS";

/** GET /api/v1/assignments/{assignmentId} — structure, parts, audience, state, and version. */
export async function GET(request: Request, { params }: { params: Promise<{ assignmentId: string }> }) {
  const { assignmentId } = await params;
  return withStaffApi(request, METHODS, "read", (context) =>
    withAssignmentAcademy(context, assignmentId, (academyId) => assignmentResponse(context, academyId, assignmentId)));
}

/** PATCH /api/v1/assignments/{assignmentId} — save an edit against the version read. */
export async function PATCH(request: Request, { params }: { params: Promise<{ assignmentId: string }> }) {
  const { assignmentId } = await params;
  return withStaffApi(request, METHODS, "write", (context) =>
    withAssignmentAcademy(context, assignmentId, (academyId) => updateAssignmentResponse(context, request, academyId, assignmentId)));
}

/** POST /api/v1/assignments/{assignmentId}/state — managers close, reopen or archive. */
export const state = {
  POST: (request: Request, p: { assignmentId: string }) => withStaffApi(request, "POST, OPTIONS", "write", (context) =>
    withAssignmentAcademy(context, p.assignmentId, (academyId) => assignmentStateResponse(context, request, academyId, p.assignmentId))),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};

/** POST /api/v1/assignments/{assignmentId}/corrections — managers correct a key or exclude a question. */
export const corrections = {
  POST: (request: Request, p: { assignmentId: string }) => withStaffApi(request, "POST, OPTIONS", "write", (context) =>
    withAssignmentAcademy(context, p.assignmentId, (academyId) => correctionResponse(context, request, academyId, p.assignmentId))),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};

/** POST /api/v1/assignments/{assignmentId}/students/{recordId}/work — record one student's work status. */
export const work = {
  POST: (request: Request, p: { assignmentId: string; recordId: string }) => withStaffApi(request, "POST, OPTIONS", "write", (context) =>
    withAssignmentAcademy(context, p.assignmentId, (academyId) => workResponse(context, request, academyId, p.assignmentId, p.recordId))),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};

export function OPTIONS(request: Request) {
  return preflight(request, METHODS);
}
