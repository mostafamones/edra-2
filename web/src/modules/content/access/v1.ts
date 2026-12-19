import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, readJson, snakeKeys, type ApiErrorCode } from "@/lib/api/http";
import { contentCallerAs } from "../data";
import { ACCESS_PAGE_SIZE, accessFilterSchema, grantReceiptSchema, historySchema, learningError, workspaceSchema } from "./types";

/**
 * Staff learning access for the bearer `/api/v1` contract (snake_case JSON), documented in
 * docs/api/learning.openapi.yaml. The same RPCs as the web lesson Access tab run as the token's user, so the
 * database decides eligibility (the lesson's academic scope, published state, open year, connection and
 * suspension, prerequisites), versions and roles. One student per command, as on the web: there is no bulk grant.
 */

const CODES: Record<string, ApiErrorCode> = {
  forbidden: "FORBIDDEN",
  validation: "INVALID_REQUEST",
  content_unavailable: "NOT_FOUND",
  student_unavailable: "STUDENT_UNAVAILABLE",
  year_closed: "YEAR_CLOSED",
  content_conflict: "ACCESS_CONFLICT",
  request_conflict: "IDEMPOTENCY_CONFLICT",
  previous_access_required: "ACCESS_CONFLICT",
  access_revoked: "ACCESS_CONFLICT",
  prerequisites_required: "PREREQUISITES_REQUIRED",
  lesson_order_required: "PREREQUISITES_REQUIRED",
};

/** Database failure → API code with the web's message (`learningError`). */
function failure(context: StaffApiContext, error: { message?: string; code?: string }) {
  const code = CODES[error.message ?? ""];
  if (!code) return apiError(context, "INTERNAL");
  let message: string | undefined;
  try { learningError(error); } catch (thrown) { message = thrown instanceof Error ? thrown.message : undefined; }
  return apiError(context, code, message ? { message } : undefined);
}

const guid = (value: string) => z.guid().safeParse(value).success;

/** Membership check (`contentCaller`); a non-member or suspended member is FORBIDDEN before any RPC. */
async function caller(context: StaffApiContext, academyId: string) {
  try {
    return await contentCallerAs(context.authority, academyId);
  } catch {
    return null;
  }
}

/** The web's per-action key: the `Idempotency-Key` UUID, reused unchanged on every retry of one action. */
function requestId(request: Request) {
  const value = request.headers.get("idempotency-key")?.trim() ?? "";
  return z.guid().safeParse(value).success ? value : null;
}

/**
 * GET /api/v1/academies/{academyId}/lessons/{lessonId}/access?q=&page=&status= — the lesson's eligible students
 * (its grade and track in its year) with their access state, 10 per page by name. `status` is a comma-separated
 * list of active, locked, expired, revoked, not_connected, suspended. Also returns the lesson's default duration,
 * its published revision (send it back when granting) and whether it can issue access now.
 */
export async function accessListResponse(context: StaffApiContext, academyId: string, lessonId: string, params: URLSearchParams) {
  if (!guid(academyId) || !guid(lessonId)) return apiError(context, "NOT_FOUND");
  const search = params.get("q") ?? "";
  const page = Number(params.get("page") ?? "0");
  const statuses = z.array(accessFilterSchema).max(6).safeParse((params.get("status") ?? "").split(",").filter(Boolean));
  if (search.length > 100 || !Number.isInteger(page) || page < 0 || page > 10000 || !statuses.success) return apiError(context, "INVALID_REQUEST");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const { data, error } = await actor.db.rpc("get_content_access_workspace", {
    p_academy_id: academyId, p_lesson_id: lessonId, p_search: search,
    p_record_offset: page * ACCESS_PAGE_SIZE, p_record_limit: ACCESS_PAGE_SIZE, p_statuses: statuses.data,
  });
  if (error) return failure(context, error);
  const parsed = workspaceSchema.safeParse(data);
  if (!parsed.success) return apiError(context, "INTERNAL");
  // The access list shows names only; phones stay on the student record.
  const { records, ...rest } = parsed.data;
  return apiJson(context, snakeKeys({ ...rest, page, pageSize: ACCESS_PAGE_SIZE, records: records.map((record) => ({ id: record.id, name: record.name, connected: record.connected, suspended: record.suspended, access: record.access })) }));
}

/** GET .../lessons/{lessonId}/access/{recordId}/history — every grant, extension and revocation with its reason. */
export async function accessHistoryResponse(context: StaffApiContext, academyId: string, lessonId: string, recordId: string) {
  if (!guid(academyId) || !guid(lessonId) || !guid(recordId)) return apiError(context, "NOT_FOUND");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const { data, error } = await actor.db.rpc("get_content_access_history", { p_academy_id: academyId, p_lesson_id: lessonId, p_record_id: recordId });
  if (error) return failure(context, error);
  const parsed = historySchema.safeParse(data);
  return parsed.success ? apiJson(context, snakeKeys({ events: parsed.data })) : apiError(context, "INTERNAL");
}

const grantBody = z.object({
  /** The grant the caller saw (null when none): a newer grant is ACCESS_CONFLICT. */
  expected_grant_id: z.guid().nullable(),
  /** The lesson's published revision the caller saw. */
  expected_revision: z.number().int().positive(),
  /** Extend instead of grant: hours added to the current access (the web form offers days × 24 or hours). */
  extension_hours: z.number().int().min(1).max(2147483647).optional(),
});

/**
 * POST .../lessons/{lessonId}/access/{recordId}/grant — grant the lesson's default duration, or extend with
 * `extension_hours` (`confirm_content_access`). Requires an `Idempotency-Key`: a retry with the same key returns
 * the original receipt; access or content that changed since review is ACCESS_CONFLICT and nothing is granted.
 */
export async function grantResponse(context: StaffApiContext, request: Request, academyId: string, lessonId: string, recordId: string) {
  if (!guid(academyId) || !guid(lessonId) || !guid(recordId)) return apiError(context, "NOT_FOUND");
  const key = requestId(request);
  if (!key) return apiError(context, "INVALID_REQUEST", { message: "Send an Idempotency-Key header containing a UUID; reuse it when retrying." });
  const body = grantBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const { data, error } = await actor.db.rpc("confirm_content_access", {
    p_academy_id: academyId, p_lesson_id: lessonId, p_record_id: recordId, p_request_id: key,
    // NULL is "no previous grant"; the generator types the argument as non-null.
    p_expected_grant_id: body.data.expected_grant_id as string, p_expected_revision: body.data.expected_revision,
    ...(body.data.extension_hours === undefined ? {} : { p_extension_hours: body.data.extension_hours }),
  });
  if (error) return failure(context, error);
  const parsed = grantReceiptSchema.safeParse(data);
  return parsed.success ? apiJson(context, snakeKeys(parsed.data)) : apiError(context, "INTERNAL");
}

/**
 * POST .../lessons/{lessonId}/access/{recordId}/revoke — revoke the named grant with a reason (1–1000 characters;
 * `revoke_content_access`, Owners/Head Admins/Admins). Requires an `Idempotency-Key`; a different current grant is
 * ACCESS_CONFLICT.
 */
export async function revokeResponse(context: StaffApiContext, request: Request, academyId: string, lessonId: string, recordId: string) {
  if (!guid(academyId) || !guid(lessonId) || !guid(recordId)) return apiError(context, "NOT_FOUND");
  const key = requestId(request);
  if (!key) return apiError(context, "INVALID_REQUEST", { message: "Send an Idempotency-Key header containing a UUID; reuse it when retrying." });
  const body = z.object({ grant_id: z.guid(), reason: z.string().trim().min(1).max(1000) }).safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  if (!actor.manager) return apiError(context, "FORBIDDEN", { message: "Only Owners, Head Admins and Admins can revoke access." });
  const { error } = await actor.db.rpc("revoke_content_access", {
    p_academy_id: academyId, p_lesson_id: lessonId, p_record_id: recordId, p_request_id: key, p_grant_id: body.data.grant_id, p_reason: body.data.reason,
  });
  if (error) return failure(context, error);
  return apiJson(context, { revoked: true });
}
