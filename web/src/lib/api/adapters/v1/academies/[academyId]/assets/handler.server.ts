import "@tanstack/react-start/server-only";

import { withStaffApi } from "@/lib/api/handler";
import { preflight } from "@/lib/api/http";
import { assetCommandResponse, assetResponse } from "@/modules/content/v1";

type Params = { academyId: string; assetId: string };

/** Bearer lesson upload state (`/api/v1/academies/{academyId}/assets/{assetId}`). */
export const GET = (request: Request, p: Params) => withStaffApi(request, "GET, POST, OPTIONS", "read", (c) => assetResponse(c, p.academyId, p.assetId));
export const POST = (request: Request, p: Params) => withStaffApi(request, "GET, POST, OPTIONS", "write", (c) => assetCommandResponse(c, request, p.academyId, p.assetId));
export const OPTIONS = (request: Request) => preflight(request, "GET, POST, OPTIONS");
