import "@tanstack/react-start/server-only";

import { withStaffApi } from "@/lib/api/handler";
import { preflight } from "@/lib/api/http";
import { assessmentLabelsResponse, setAssessmentLabelResponse } from "@/modules/assessments/v1.server";

const METHODS = "GET, POST, OPTIONS";

/** GET /api/v1/academies/{academyId}/assessments/labels — the assessment label catalog. */
export async function GET(request: Request, { params }: { params: Promise<{ academyId: string }> }) {
  const { academyId } = await params;
  return withStaffApi(request, METHODS, "read", (context) => assessmentLabelsResponse(context, academyId));
}

/** POST /api/v1/academies/{academyId}/assessments/labels — apply or remove one label on one assessment. */
export async function POST(request: Request, { params }: { params: Promise<{ academyId: string }> }) {
  const { academyId } = await params;
  return withStaffApi(request, METHODS, "write", (context) => setAssessmentLabelResponse(context, request, academyId));
}

export function OPTIONS(request: Request) {
  return preflight(request, METHODS);
}
