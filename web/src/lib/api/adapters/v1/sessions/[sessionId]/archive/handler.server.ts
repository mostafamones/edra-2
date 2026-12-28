import "@tanstack/react-start/server-only";

import { withStaffApi } from "@/lib/api/handler";
import { preflight } from "@/lib/api/http";
import { archiveSessionResponse } from "@/modules/sessions/v1";

const METHODS = "POST, OPTIONS";

/** POST /api/v1/sessions/{sessionId}/archive — archives the session (see `archiveSessionResponse`). */
export async function ARCHIVE(request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  return withStaffApi(request, METHODS, "write", (context) => archiveSessionResponse(context, request, sessionId, "archive"));
}

/** POST /api/v1/sessions/{sessionId}/restore — restores an archived session. */
export async function RESTORE(request: Request, { params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  return withStaffApi(request, METHODS, "write", (context) => archiveSessionResponse(context, request, sessionId, "restore"));
}

export function OPTIONS(request: Request) {
  return preflight(request, METHODS);
}
