import "@tanstack/react-start/server-only";

import { withStaffApi } from "@/lib/api/handler";
import { preflight } from "@/lib/api/http";
import * as v1 from "@/modules/students/records/v1";

type Params = { academyId: string; recordId?: string };
const query = (request: Request) => new URL(request.url).searchParams;

/** Bearer staff student routes (`/api/v1/academies/{academyId}/students…`); each method names its route's methods. */
export const students = {
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, POST, OPTIONS", "read", (c) => v1.studentsResponse(c, p.academyId, query(request))),
  POST: (request: Request, p: Params) => withStaffApi(request, "GET, POST, OPTIONS", "write", (c) => v1.createStudentResponse(c, request, p.academyId)),
  OPTIONS: (request: Request) => preflight(request, "GET, POST, OPTIONS"),
};
const post = (run: (c: Parameters<Parameters<typeof withStaffApi>[3]>[0], request: Request, p: Params) => Promise<Response>) => ({
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) => run(c, request, p)),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
});
export const archive = post((c, request, p) => v1.archiveStudentsResponse(c, request, p.academyId));
export const groupPreview = post((c, request, p) => v1.previewStudentGroupResponse(c, request, p.academyId));
export const group = post((c, request, p) => v1.setStudentGroupResponse(c, request, p.academyId));
export const suspensionPreview = post((c, request, p) => v1.previewSuspensionResponse(c, request, p.academyId));
export const suspension = post((c, request, p) => v1.setSuspensionResponse(c, request, p.academyId));

export const record = {
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, PATCH, OPTIONS", "read", (c) => v1.studentResponse(c, p.academyId, p.recordId!)),
  PATCH: (request: Request, p: Params) => withStaffApi(request, "GET, PATCH, OPTIONS", "write", (c) => v1.updateStudentResponse(c, request, p.academyId, p.recordId!)),
  OPTIONS: (request: Request) => preflight(request, "GET, PATCH, OPTIONS"),
};
const get = (run: (c: Parameters<Parameters<typeof withStaffApi>[3]>[0], request: Request, p: Params) => Promise<Response>) => ({
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, OPTIONS", "read", (c) => run(c, request, p)),
  OPTIONS: (request: Request) => preflight(request, "GET, OPTIONS"),
});
export const attendance = get((c, request, p) => v1.studentAttendanceResponse(c, p.academyId, p.recordId!, query(request)));
export const assessments = get((c, request, p) => v1.studentAssessmentsResponse(c, p.academyId, p.recordId!, query(request)));
export const learning = get((c, request, p) => v1.studentLearningResponse(c, p.academyId, p.recordId!, query(request)));
export const parentReport = get((c, _request, p) => v1.parentReportResponse(c, p.academyId, p.recordId!));
export const parentReportAttendance = get((c, request, p) => v1.parentReportAttendanceResponse(c, p.academyId, p.recordId!, query(request)));
export const reportLink = {
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, POST, OPTIONS", "read", (c) => v1.reportLinkResponse(c, request, p.academyId, p.recordId!)),
  POST: (request: Request, p: Params) => withStaffApi(request, "GET, POST, OPTIONS", "write", (c) => v1.reportLinkResponse(c, request, p.academyId, p.recordId!)),
  OPTIONS: (request: Request) => preflight(request, "GET, POST, OPTIONS"),
};
