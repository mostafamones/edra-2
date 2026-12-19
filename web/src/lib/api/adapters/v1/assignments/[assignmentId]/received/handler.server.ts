import "@tanstack/react-start/server-only";

import { withStaffApi } from "@/lib/api/handler";
import { preflight } from "@/lib/api/http";
import { receivedFileResponse, receivedResponse, withAssignmentAcademy } from "@/modules/assignments/server";

const METHODS = "GET, OPTIONS";

/** GET /api/v1/assignments/{assignmentId}/students/{recordId}/received — accepted online work for review. */
export function GET_WORK(request: Request, params: { assignmentId: string; recordId: string }) {
  return withStaffApi(request, METHODS, "read", (context) =>
    withAssignmentAcademy(context, params.assignmentId, (academyId) => receivedResponse(context, academyId, params.assignmentId, params.recordId)));
}

/** GET /api/v1/assignments/{assignmentId}/received-files/{fileId} — a short-lived URL for one accepted file. */
export function GET_FILE(request: Request, params: { assignmentId: string; fileId: string }) {
  return withStaffApi(request, METHODS, "read", (context) =>
    withAssignmentAcademy(context, params.assignmentId, (academyId) => receivedFileResponse(context, academyId, params.fileId)));
}

export function OPTIONS(request: Request) {
  return preflight(request, METHODS);
}
