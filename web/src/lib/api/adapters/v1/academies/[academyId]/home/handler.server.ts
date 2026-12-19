import "@tanstack/react-start/server-only";

import { z } from "zod";
import { withStaffApi } from "@/lib/api/handler";
import { apiError, apiJson, preflight, snakeKeys } from "@/lib/api/http";
import { overviewSchema } from "@/modules/home/schema";

const METHODS = "GET, OPTIONS";

/**
 * GET /api/v1/academies/{academyId}/home — the Staff Home overview (`staff_home`) for bearer clients, snake_case.
 * Runs as the token's user: the projection checks the live academy role, restricts every source to the academy
 * and open year, omits manager-only tasks for instructors and returns no contact details.
 */
export async function GET(request: Request, { params }: { params: Promise<{ academyId: string }> }) {
  const { academyId } = await params;
  return withStaffApi(request, METHODS, "read", async (context) => {
    if (!z.guid().safeParse(academyId).success) return apiError(context, "NOT_FOUND");
    const { data, error } = await context.authority.db.rpc("staff_home", { p_academy_id: academyId });
    if (error) return apiError(context, error.message === "forbidden" ? "FORBIDDEN" : "INTERNAL");
    const overview = overviewSchema.safeParse(data);
    return overview.success ? apiJson(context, snakeKeys(overview.data)) : apiError(context, "INTERNAL");
  });
}

export function OPTIONS(request: Request) {
  return preflight(request, METHODS);
}
