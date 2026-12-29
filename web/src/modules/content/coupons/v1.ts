import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, readJson, type ApiErrorCode } from "@/lib/api/http";
import { learningError } from "../access/types";
import { contentCallerAs } from "../data";
import { availableCouponTypes, COUPON_PATTERN, couponColorSchema, couponBatchPageSchema, couponOptionsSchema, formatCoupon, prefixSchema, withAcademyScopes } from "./types";

/**
 * Academy coupons for the bearer `/api/v1` contract (snake_case JSON), documented in docs/api/coupons.openapi.yaml.
 * The same RPCs as the web Coupons page run as the token's user, so the database decides roles (every staff role
 * inspects batches and generates codes; Owners, Head Admins and Admins manage types and revoke unused codes), open
 * years and retries. Generated codes are credentials: responses carry them only on the batch read, never in errors.
 * Printing stays a browser-only web delivery; there is no student redemption here.
 */

const CODES: Record<string, ApiErrorCode> = {
  forbidden: "FORBIDDEN",
  validation: "INVALID_REQUEST",
  year_closed: "YEAR_CLOSED",
  request_conflict: "IDEMPOTENCY_CONFLICT",
  coupon_type_exists: "COUPON_TYPE_EXISTS",
  coupon_type_in_use: "COUPON_TYPE_IN_USE",
  code_unavailable: "COUPON_UNAVAILABLE",
};

/** Database failure → API code with the web's message (`learningError`). Unknown failures are INTERNAL (retry the key). */
function failure(context: StaffApiContext, error: { message?: string; code?: string }) {
  const code = CODES[error.message ?? ""];
  if (!code) return apiError(context, "INTERNAL");
  let message: string | undefined;
  try { learningError(error); } catch (thrown) { message = thrown instanceof Error ? thrown.message : undefined; }
  return apiError(context, code, {
    ...(message ? { message } : {}),
    ...(code === "COUPON_UNAVAILABLE" ? { status: 409 } : {}),
  });
}

const guid = (value: string) => z.guid().safeParse(value).success;
const MANAGERS_ONLY = "Only Owners, Head Admins and Admins can do this.";
const KEY_REQUIRED = "Send an Idempotency-Key header containing a UUID; reuse it when retrying.";

/** Membership check (`contentCaller`); a non-member or suspended member is FORBIDDEN before any RPC. */
async function caller(context: StaffApiContext, academyId: string) {
  try {
    return await contentCallerAs(context.authority, academyId);
  } catch {
    return null;
  }
}

/** The web's per-action request id: the `Idempotency-Key` UUID, reused unchanged on every retry of one action. */
function requestId(request: Request) {
  const value = request.headers.get("idempotency-key")?.trim() ?? "";
  return z.guid().safeParse(value).success ? value : null;
}

const stockSchema = z.array(z.object({ type_id: z.guid(), unused: z.number().int().min(0), available: z.number().int().min(0) }));

/**
 * GET /api/v1/academies/{academyId}/coupons/types — the open year (the newest one, as on the web) with its academy
 * coupon types, default first. When the academy Regular default has not been created yet it is listed with a null
 * `id`; generating from it or changing its prefix creates it. `manager` says whether types can be managed here. Each
 * type carries its `color` (null: the client's default), its `unused` codes and how many of them are `available` to copy in the current distribution round.
 */
export async function couponTypesResponse(context: StaffApiContext, academyId: string) {
  if (!guid(academyId)) return apiError(context, "NOT_FOUND");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const { data, error } = await actor.db.rpc("get_content_coupon_options", { p_academy_id: academyId });
  if (error) return failure(context, error);
  const options = couponOptionsSchema.safeParse(data);
  if (!options.success) return apiError(context, "INTERNAL");
  const scope = withAcademyScopes(options.data.programs.filter((p) => !p.closed))[0];
  const types = scope ? availableCouponTypes(options.data.types, scope) : [];
  let stock = new Map<string, { unused: number; available: number }>();
  if (scope) {
    const read = await actor.db.rpc("get_content_coupon_stock", { p_academy_id: academyId, p_year_id: scope.yearId });
    if (read.error) return failure(context, read.error);
    const parsed = stockSchema.safeParse(read.data);
    if (!parsed.success) return apiError(context, "INTERNAL");
    stock = new Map(parsed.data.map((s) => [s.type_id, s]));
  }
  return apiJson(context, {
    manager: actor.manager,
    year: scope ? { id: scope.yearId, start_year: scope.year } : null,
    types: types.map((t) => {
      const counts = t.virtual ? undefined : stock.get(t.id);
      return { id: t.virtual ? null : t.id, name: t.name, prefix: t.prefix, is_default: t.isDefault, color: t.color ?? null, unused: counts?.unused ?? 0, available: counts?.available ?? 0 };
    }),
  });
}

const BATCH_PAGE = 25;

/**
 * GET .../coupons/batches?year_id=&q=&prefix=&page= — the academy-wide batches, newest first, 25 per page.
 * `year_id` narrows to one academic year (the web passes the open year); `q` searches type names and codes
 * (spaces and hyphens ignored); `prefix` is the first three letters of a type's current prefix.
 */
export async function couponBatchesResponse(context: StaffApiContext, academyId: string, params: URLSearchParams) {
  if (!guid(academyId)) return apiError(context, "NOT_FOUND");
  const input = z.object({
    yearId: z.guid().nullable(),
    search: z.string().max(100),
    prefix: z.string().regex(/^[A-Z]{2,3}$/).nullable(),
    page: z.coerce.number().int().min(0).max(4000),
  }).safeParse({ yearId: params.get("year_id") || null, search: params.get("q") ?? "", prefix: params.get("prefix") || null, page: params.get("page") ?? "0" });
  if (!input.success) return apiError(context, "INVALID_REQUEST");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const { yearId, search, prefix, page } = input.data;
  const { data, error } = await actor.db.rpc("get_content_coupon_batches", {
    p_academy_id: academyId, p_year_id: yearId ?? undefined, p_academy_wide: true, p_prefix: prefix ?? undefined, p_search: search, p_offset: page * BATCH_PAGE,
  });
  if (error) return failure(context, error);
  const parsed = couponBatchPageSchema.safeParse(data);
  if (!parsed.success) return apiError(context, "INTERNAL");
  return apiJson(context, {
    manager: actor.manager, page, page_size: BATCH_PAGE, has_more: parsed.data.hasMore,
    batches: parsed.data.batches.map((b) => ({
      id: b.id, created_at: b.created_at, prefix: b.prefix, quantity: b.quantity, type_name: b.type_name,
      created_by_name: b.created_by_name, closed: b.closed, redeemed: b.redeemed, revoked: b.revoked,
    })),
  });
}

// The batch read names the redeemed lesson `unit_title` in the database function; accept either spelling.
const batchCodesSchema = z.object({ manager: z.boolean(), codes: z.array(z.object({
  id: z.guid(), code: z.string().regex(COUPON_PATTERN), prefix: z.string().regex(/^[A-Z0-9]+(-[A-Z0-9]+)*$/), status: z.enum(["unused", "redeemed", "revoked"]),
  redeemed_at: z.string().nullable(), student_name: z.string().nullable(), lesson_title: z.string().nullish(), unit_title: z.string().nullish(), copied_at: z.string().nullish(),
})) });

/**
 * GET .../coupons/batches/{batchId} — every coupon of one batch with its originally issued prefix, `display_code`
 * (the full printed form, such as `REG-AB7K-9M3R`), status, redemption and when it was last copied for distribution.
 * Codes are credentials: never log them.
 */
export async function couponBatchResponse(context: StaffApiContext, academyId: string, batchId: string) {
  if (!guid(academyId) || !guid(batchId)) return apiError(context, "NOT_FOUND");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const { data, error } = await actor.db.rpc("get_content_coupon_batch", { p_academy_id: academyId, p_batch_id: batchId });
  // A batch of another academy, or none, is `validation` in the database: answer NOT_FOUND without saying which.
  if (error?.message === "validation") return apiError(context, "NOT_FOUND");
  if (error) return failure(context, error);
  const parsed = batchCodesSchema.safeParse(data);
  if (!parsed.success) return apiError(context, "INTERNAL");
  return apiJson(context, {
    manager: actor.manager,
    codes: parsed.data.codes.map((c) => ({
      id: c.id, code: c.code, prefix: c.prefix, display_code: formatCoupon(c.code, c.prefix), status: c.status,
      redeemed_at: c.redeemed_at, student_name: c.student_name, lesson_title: c.lesson_title ?? c.unit_title ?? null,
      copied_at: c.copied_at ?? null,
    })),
  });
}

const generateBody = z.object({ year_id: z.guid(), type_id: z.guid().nullable(), quantity: z.number().int().min(1).max(1000) });

/**
 * POST .../coupons/batches — generate one batch of a type (null: the academy Regular default of `year_id`). Requires
 * an `Idempotency-Key`, which becomes the batch id: a retry with the same key and body answers the same batch and
 * never generates twice; the same key with another body is IDEMPOTENCY_CONFLICT. Codes are read from the batch.
 */
export async function generateCouponsResponse(context: StaffApiContext, request: Request, academyId: string) {
  if (!guid(academyId)) return apiError(context, "NOT_FOUND");
  const key = requestId(request);
  if (!key) return apiError(context, "INVALID_REQUEST", { message: KEY_REQUIRED });
  const body = generateBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const { year_id: yearId, type_id: typeId, quantity } = body.data;
  const { data, error } = typeId
    ? await actor.db.rpc("generate_content_coupons", { p_academy_id: academyId, p_type_id: typeId, p_quantity: quantity, p_request_id: key })
    : await actor.db.rpc("generate_academy_default_coupons", { p_academy_id: academyId, p_year_id: yearId, p_quantity: quantity, p_request_id: key });
  if (error) return failure(context, error);
  const parsed = z.object({ batchId: z.guid(), codes: z.array(z.unknown()) }).safeParse(data);
  return parsed.success ? apiJson(context, { batch_id: parsed.data.batchId, quantity: parsed.data.codes.length }) : apiError(context, "INTERNAL");
}

/** POST .../coupons/codes/{couponId}/revoke — revoke one unused code (managers). Redeemed or unknown is COUPON_UNAVAILABLE. */
export async function revokeCouponResponse(context: StaffApiContext, request: Request, academyId: string, couponId: string) {
  if (!guid(academyId) || !guid(couponId)) return apiError(context, "NOT_FOUND");
  const key = requestId(request);
  if (!key) return apiError(context, "INVALID_REQUEST", { message: KEY_REQUIRED });
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  if (!actor.manager) return apiError(context, "FORBIDDEN", { message: MANAGERS_ONLY });
  const { error } = await actor.db.rpc("revoke_content_coupon", { p_academy_id: academyId, p_coupon_id: couponId, p_request_id: key });
  if (error) return failure(context, error);
  return apiJson(context, { revoked: true });
}

const issueBody = z.object({ reuse: z.boolean().optional() }).strict();
const issuedSchema = z.union([
  z.object({ reuse_required: z.literal(true), unused: z.number().int().min(0) }),
  z.object({ coupon_id: z.guid(), reused: z.boolean(), code: z.string().regex(COUPON_PATTERN), prefix: z.string(), batch_id: z.guid() }),
]);

/**
 * POST .../coupons/types/{typeId}/issue — copy the next code of a type for one student, shared by every staff member.
 * The server picks an unused code not yet copied in the current round (never copied first, then the oldest copy) and
 * marks it copied. When every unused code has been copied this round it answers `{ reuse_required: true, unused }`
 * and changes nothing; repeat with `reuse: true` (a new key) to start a new round with the code copied longest ago.
 * No unused code is COUPON_UNAVAILABLE. Requires an `Idempotency-Key`; a retry answers the same code.
 */
export async function issueCouponResponse(context: StaffApiContext, request: Request, academyId: string, typeId: string) {
  if (!guid(academyId) || !guid(typeId)) return apiError(context, "NOT_FOUND");
  const key = requestId(request);
  if (!key) return apiError(context, "INVALID_REQUEST", { message: KEY_REQUIRED });
  const body = issueBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const { data, error } = await actor.db.rpc("issue_content_coupon", { p_academy_id: academyId, p_type_id: typeId, p_reuse: body.data.reuse ?? false, p_request_id: key });
  if (error) return failure(context, error);
  const parsed = issuedSchema.safeParse(data);
  if (!parsed.success) return apiError(context, "INTERNAL");
  if ("reuse_required" in parsed.data) return apiJson(context, { reuse_required: true, unused: parsed.data.unused });
  const c = parsed.data;
  return apiJson(context, { reuse_required: false, coupon: { id: c.coupon_id, batch_id: c.batch_id, display_code: formatCoupon(c.code, c.prefix), reused: c.reused } });
}

const copiedBody = z.object({ coupon_ids: z.array(z.guid()).min(1).max(1000) }).strict();

/**
 * POST .../coupons/codes/copied — record that staff copied or shared these codes outside the rotation (one code, or a
 * batch's codes). Only unused codes are marked; the answer counts them. Requires an `Idempotency-Key`.
 */
export async function markCouponsCopiedResponse(context: StaffApiContext, request: Request, academyId: string) {
  if (!guid(academyId)) return apiError(context, "NOT_FOUND");
  const key = requestId(request);
  if (!key) return apiError(context, "INVALID_REQUEST", { message: KEY_REQUIRED });
  const body = copiedBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  const { data, error } = await actor.db.rpc("mark_content_coupons_copied", { p_academy_id: academyId, p_coupon_ids: body.data.coupon_ids, p_request_id: key });
  if (error) return failure(context, error);
  const parsed = z.object({ copied: z.number().int().min(0) }).safeParse(data);
  return parsed.success ? apiJson(context, parsed.data) : apiError(context, "INTERNAL");
}

const nameSchema = z.string().trim().min(1).max(80);

/** POST .../coupons/types — create an academy type for the year (managers). The `Idempotency-Key` becomes the type id. */
export async function createCouponTypeResponse(context: StaffApiContext, request: Request, academyId: string) {
  if (!guid(academyId)) return apiError(context, "NOT_FOUND");
  const key = requestId(request);
  if (!key) return apiError(context, "INVALID_REQUEST", { message: KEY_REQUIRED });
  const body = z.object({ year_id: z.guid(), name: nameSchema, prefix: prefixSchema, color: couponColorSchema.nullable().optional() }).safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  if (!actor.manager) return apiError(context, "FORBIDDEN", { message: MANAGERS_ONLY });
  const { data, error } = await actor.db.rpc("create_academy_coupon_type", { p_academy_id: academyId, p_year_id: body.data.year_id, p_name: body.data.name, p_prefix: body.data.prefix, p_request_id: key });
  if (error) return failure(context, error);
  const parsed = z.object({ id: z.guid() }).safeParse(data);
  if (!parsed.success) return apiError(context, "INTERNAL");
  // The color is stored after the type exists; setting a value is idempotent, so a retry repeats it safely.
  if (body.data.color) {
    const colored = await actor.db.rpc("set_content_coupon_type_color", { p_academy_id: academyId, p_type_id: parsed.data.id, p_year_id: body.data.year_id, p_color: body.data.color });
    if (colored.error) return failure(context, colored.error);
  }
  return apiJson(context, parsed.data);
}

const changeBody = z.union([
  z.object({ name: nameSchema }).strict(),
  z.object({ prefix: prefixSchema }).strict(),
  z.object({ prefix: prefixSchema, year_id: z.guid() }).strict(),
  z.object({ color: couponColorSchema.nullable() }).strict(),
  z.object({ color: couponColorSchema.nullable(), year_id: z.guid() }).strict(),
]);

/**
 * PATCH .../coupons/types/{typeId} — rename (`name`), change the prefix (`prefix`) or the color (`color`, null for the
 * default) of a type, one field per command (managers). `typeId` `default` with `year_id` changes the prefix or color
 * of a year's academy Regular that has not been created yet. Issued batches keep their original prefix. Requires an `Idempotency-Key`.
 */
export async function changeCouponTypeResponse(context: StaffApiContext, request: Request, academyId: string, typeId: string) {
  const isDefault = typeId === "default";
  if (!guid(academyId) || (!isDefault && !guid(typeId))) return apiError(context, "NOT_FOUND");
  const key = requestId(request);
  if (!key) return apiError(context, "INVALID_REQUEST", { message: KEY_REQUIRED });
  const body = changeBody.safeParse(await readJson(request));
  if (!body.success) return apiError(context, "INVALID_REQUEST");
  const change = body.data;
  if (isDefault !== ("year_id" in change)) return apiError(context, "INVALID_REQUEST");
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  if (!actor.manager) return apiError(context, "FORBIDDEN", { message: MANAGERS_ONLY });
  if ("color" in change) {
    const { error } = await actor.db.rpc("set_content_coupon_type_color", {
      p_academy_id: academyId, p_type_id: isDefault ? null : typeId, p_year_id: "year_id" in change ? change.year_id : null, p_color: change.color,
    });
    if (error) return failure(context, error);
    return apiJson(context, { color: change.color });
  }
  const { error } = "name" in change
    ? await actor.db.rpc("rename_content_coupon_type", { p_academy_id: academyId, p_type_id: typeId, p_name: change.name, p_request_id: key })
    : "year_id" in change
      ? await actor.db.rpc("change_academy_default_prefix", { p_academy_id: academyId, p_year_id: change.year_id, p_prefix: change.prefix, p_request_id: key })
      : await actor.db.rpc("change_content_coupon_prefix", { p_academy_id: academyId, p_type_id: typeId, p_prefix: change.prefix, p_request_id: key });
  if (error) return failure(context, error);
  return apiJson(context, "name" in change ? { name: change.name } : { prefix: change.prefix });
}

/**
 * POST .../coupons/types/{typeId}/delete — remove a type no lesson uses (managers). The default cannot be removed; issued
 * coupons stay in history. Requires an `Idempotency-Key`.
 */
export async function deleteCouponTypeResponse(context: StaffApiContext, request: Request, academyId: string, typeId: string) {
  if (!guid(academyId) || !guid(typeId)) return apiError(context, "NOT_FOUND");
  const key = requestId(request);
  if (!key) return apiError(context, "INVALID_REQUEST", { message: KEY_REQUIRED });
  const actor = await caller(context, academyId);
  if (!actor) return apiError(context, "FORBIDDEN");
  if (!actor.manager) return apiError(context, "FORBIDDEN", { message: MANAGERS_ONLY });
  const { error } = await actor.db.rpc("delete_content_coupon_type", { p_academy_id: academyId, p_type_id: typeId, p_request_id: key });
  if (error) return failure(context, error);
  return apiJson(context, { deleted: true });
}
