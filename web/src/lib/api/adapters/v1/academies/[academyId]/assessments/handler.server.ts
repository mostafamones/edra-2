import "@tanstack/react-start/server-only";

import { withStaffApi } from "@/lib/api/handler";
import { preflight } from "@/lib/api/http";
import { assessmentsResponse } from "@/modules/assessments/v1.server";

const METHODS = "GET, OPTIONS";

/** GET /api/v1/academies/{academyId}/assessments — assignments and exams in one list, as the web Assessments page. */
export async function GET(request: Request, { params }: { params: Promise<{ academyId: string }> }) {
  const { academyId } = await params;
  return withStaffApi(request, METHODS, "read", (context) => assessmentsResponse(context, academyId, new URL(request.url).searchParams));
}

export function OPTIONS(request: Request) {
  return preflight(request, METHODS);
}
