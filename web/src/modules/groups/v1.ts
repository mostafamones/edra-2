import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, readJson, snakeKeys, type ApiErrorCode } from "@/lib/api/http";
import { archiveGroup, createGroup, restoreGroup, updateGroup } from "./actions.server";
import { getGroupAs, listGroupsAs } from "./read.server";

/**
 * The groups part of the bearer `/api/v1` contract (snake_case JSON). Reads only: group management stays a web
 * action for Owners, Head Admins and Admins. Every read runs as the token's user (RLS active) after an
 * active-membership check, is restricted to the academy and its open year, and returns no contact details.
 */

const READ_ERRORS = { 400: "INVALID_REQUEST", 403: "FORBIDDEN", 404: "NOT_FOUND", 500: "INTERNAL" } as const satisfies Record<number, ApiErrorCode>;

/**
 * GET /api/v1/academies/{academyId}/groups?archive=active|archived|all — the open year's groups (unarchived by
 * default) with enrollment, meetings and `updated_at` for edits.
 */
export async function groupsResponse(context: StaffApiContext, academyId: string, params: URLSearchParams = new URLSearchParams()) {
  const result = await listGroupsAs(context.authority, academyId, params.get("archive") ?? "active");
  return result.ok ? apiJson(context, snakeKeys(result.data)) : apiError(context, READ_ERRORS[result.status]);
}

/**
 * GET /api/v1/academies/{academyId}/groups/{groupId} — one open-year group with its meetings and active roster
 * (annual record id, name, current student code, participation). No phone numbers.
 */
export async function groupResponse(context: StaffApiContext, academyId: string, groupId: string) {
  const result = await getGroupAs(context.authority, academyId, groupId);
  return result.ok ? apiJson(context, snakeKeys(result.data)) : apiError(context, READ_ERRORS[result.status]);
}

const groupBody = z.object({
  name: z.string(), level_id: z.string(), track_id: z.string().nullable().default(null),
  capacity: z.number().int().nullable().default(null), notes: z.string().nullable().default(null),
});
const toInput = (academyId: string, body: z.infer<typeof groupBody>) => ({
  academyId, name: body.name, levelId: body.level_id, trackId: body.track_id, capacity: body.capacity, notes: body.notes,
});

const GROUP_CODES: Record<string, ApiErrorCode> = {
  forbidden: "FORBIDDEN", validation: "INVALID_REQUEST", not_found: "NOT_FOUND", stale: "STALE_RECORD", in_use: "GROUP_IN_USE",
  name_taken: "GROUP_NAME_TAKEN", year_unavailable: "YEAR_CLOSED",
};
function groupResult(context: StaffApiContext, result: Awaited<ReturnType<typeof createGroup>>, status = 200) {
  if (result.ok) return apiJson(context, snakeKeys({ id: result.id ?? null, updatedAt: result.updatedAt ?? null }), status);
  const code = GROUP_CODES[result.code ?? ""];
  return code ? apiError(context, code, { message: result.message }) : apiError(context, "INTERNAL");
}

/**
 * POST /api/v1/academies/{academyId}/groups — create a group in the open year (Owners, Head Admins, Admins; the
 * group's level/track rules and the unique active name are the database's). Not idempotent: a repeat after a lost
 * answer is GROUP_NAME_TAKEN rather than a second group.
 */
export async function createGroupResponse(context: StaffApiContext, request: Request, academyId: string) {
  const body = groupBody.safeParse(await readJson(request));
  if (!z.guid().safeParse(academyId).success || !body.success) return apiError(context, "INVALID_REQUEST");
  return groupResult(context, await createGroup(toInput(academyId, body.data), context.authority), 201);
}

/**
 * PATCH /api/v1/academies/{academyId}/groups/{groupId} — name, grade, track, capacity and notes with
 * `expected_updated_at`; a group changed since then is STALE_RECORD and nothing is written. Grade or track can't
 * change while schedules or student records use the group (GROUP_IN_USE).
 */
export async function updateGroupResponse(context: StaffApiContext, request: Request, academyId: string, groupId: string) {
  const body = groupBody.extend({ expected_updated_at: z.string().min(1) }).safeParse(await readJson(request));
  if (!z.guid().safeParse(academyId).success || !body.success) return apiError(context, "INVALID_REQUEST");
  return groupResult(context, await updateGroup(groupId, toInput(academyId, body.data), context.authority, body.data.expected_updated_at));
}

/** POST .../groups/{groupId}/archive and /restore. Archiving is refused while schedules or student records use it. */
export async function archiveGroupResponse(context: StaffApiContext, academyId: string, groupId: string, archived: boolean) {
  const result = archived ? await archiveGroup(academyId, groupId, context.authority) : await restoreGroup(academyId, groupId, context.authority);
  return groupResult(context, result);
}
