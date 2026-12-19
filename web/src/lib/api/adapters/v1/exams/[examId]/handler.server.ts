import "@tanstack/react-start/server-only";
import { withStaffApi } from "@/lib/api/handler";
import { preflight } from "@/lib/api/http";
import { examResponse, updateExamResponse, withExamAcademy } from "@/modules/exams/server";

const METHODS = "GET, PATCH, OPTIONS";

/** GET /api/v1/exams/{examId} — preparation, window, phase, key and correction history (staff). */
export async function GET(request: Request, { params }: { params: Promise<{ examId: string }> }) {
  const { examId } = await params;
  return withStaffApi(request, METHODS, "read", (context) =>
    withExamAcademy(context, examId, (academyId) => examResponse(context, academyId, examId)));
}

/** PATCH /api/v1/exams/{examId} — save preparation (and, for managers, the window) against the version read. */
export async function PATCH(request: Request, { params }: { params: Promise<{ examId: string }> }) {
  const { examId } = await params;
  return withStaffApi(request, METHODS, "write", (context) =>
    withExamAcademy(context, examId, (academyId) => updateExamResponse(context, request, academyId, examId)));
}

export function OPTIONS(request: Request) {
  return preflight(request, METHODS);
}
