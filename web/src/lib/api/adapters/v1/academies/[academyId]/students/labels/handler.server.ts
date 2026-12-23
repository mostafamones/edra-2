import "@tanstack/react-start/server-only";

import { withStaffApi } from "@/lib/api/handler";
import { preflight } from "@/lib/api/http";
import { setStudentLabelResponse } from "@/modules/labels/v1.server";

const METHODS = "POST, OPTIONS";

/** POST /api/v1/academies/{academyId}/students/labels — apply or remove one label. */
export async function POST(request: Request, { params }: { params: Promise<{ academyId: string }> }) {
  const { academyId } = await params;
  return withStaffApi(request, METHODS, "write", (context) => setStudentLabelResponse(context, request, academyId));
}

export function OPTIONS(request: Request) {
  return preflight(request, METHODS);
}
