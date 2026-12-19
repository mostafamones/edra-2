import "@tanstack/react-start/server-only";

import { withStaffApi } from "@/lib/api/handler";
import { preflight } from "@/lib/api/http";
import { archiveGroupResponse, createGroupResponse, groupResponse, groupsResponse, updateGroupResponse } from "@/modules/groups/v1";

const LIST = "GET, POST, OPTIONS";
const ONE = "GET, PATCH, OPTIONS";
const COMMAND = "POST, OPTIONS";

/** GET /api/v1/academies/{academyId}/groups */
export function GET(request: Request, params: { academyId: string }) {
  return withStaffApi(request, LIST, "read", (context) => groupsResponse(context, params.academyId, new URL(request.url).searchParams));
}

/** POST /api/v1/academies/{academyId}/groups */
export function POST(request: Request, params: { academyId: string }) {
  return withStaffApi(request, LIST, "write", (context) => createGroupResponse(context, request, params.academyId));
}

export function OPTIONS(request: Request) {
  return preflight(request, LIST);
}

/** GET /api/v1/academies/{academyId}/groups/{groupId} */
export function GET_ONE(request: Request, params: { academyId: string; groupId: string }) {
  return withStaffApi(request, ONE, "read", (context) => groupResponse(context, params.academyId, params.groupId));
}

/** PATCH /api/v1/academies/{academyId}/groups/{groupId} */
export function PATCH_ONE(request: Request, params: { academyId: string; groupId: string }) {
  return withStaffApi(request, ONE, "write", (context) => updateGroupResponse(context, request, params.academyId, params.groupId));
}

export const OPTIONS_ONE = (request: Request) => preflight(request, ONE);

/** POST .../groups/{groupId}/archive and .../restore */
export const ARCHIVE = (request: Request, params: { academyId: string; groupId: string }) =>
  withStaffApi(request, COMMAND, "write", (context) => archiveGroupResponse(context, params.academyId, params.groupId, true));
export const RESTORE = (request: Request, params: { academyId: string; groupId: string }) =>
  withStaffApi(request, COMMAND, "write", (context) => archiveGroupResponse(context, params.academyId, params.groupId, false));
export const OPTIONS_COMMAND = (request: Request) => preflight(request, COMMAND);
