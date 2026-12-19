import "@tanstack/react-start/server-only";

import { z } from "zod";
import { withStaffApi } from "@/lib/api/handler";
import { apiError, apiJson, preflight, snakeKeys } from "@/lib/api/http";
import { readTaught } from "@/modules/content/teaching/data";
import { withSessionAcademy } from "@/modules/sessions/v1";

const METHODS = "GET, OPTIONS";

/**
 * GET /api/v1/sessions/{sessionId}/lessons — the lessons recorded as taught in a session, its lock reason and change
 * history (`get_session_content`, read as the token's user after a membership check). Read-only: editing stays on the web.
 */
export async function GET(request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  return withStaffApi(request, METHODS, "read", async (context) => {
    if (!z.guid().safeParse(sessionId).success) return apiError(context, "NOT_FOUND");
    return withSessionAcademy(context, sessionId, async (academyId) => {
      try {
        return apiJson(context, snakeKeys(await readTaught({ academyId, sessionId }, context.authority)));
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        return apiError(context, /permission/i.test(message) ? "FORBIDDEN" : /not found/i.test(message) ? "NOT_FOUND" : "INTERNAL");
      }
    });
  });
}

export function OPTIONS(request: Request) {
  return preflight(request, METHODS);
}
