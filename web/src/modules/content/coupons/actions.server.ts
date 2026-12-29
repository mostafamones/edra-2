import "@tanstack/react-start/server-only";

import { z } from "zod";
import { contentCaller, contentResult } from "../data";
import { learningError } from "../access/types";
import { couponBatchCodesSchema, couponBatchPageSchema, couponBatchSchema, couponColorSchema, couponIssueSchema, couponOptionsSchema, couponStockSchema, formatCoupon, prefixSchema, type CouponIssue } from "./types";

const academyInput = z.object({ academyId: z.guid() });
const requestInput = academyInput.extend({ requestId: z.guid() });
// A null level targets the whole academy for the year.
const scopeInput = z.object({ yearId: z.guid(), levelId: z.null().default(null), trackId: z.null().default(null) });

export async function loadCouponOptions(value: unknown) {
  return contentResult(async () => {
    const { academyId } = academyInput.parse(value);
    const { db, userId } = await contentCaller(academyId);
    const { data, error } = await db.rpc("get_content_coupon_options", { p_academy_id: academyId });
    learningError(error);
    const options = couponOptionsSchema.safeParse(data);
    if (!options.success) throw new Error("Could not load coupon settings. Refresh and try again.");
    return { ...options.data, userId };
  });
}

export async function loadCouponBatches(value: unknown) {
  return contentResult(async () => {
    const input = academyInput.extend({ yearId: z.guid().nullable(), levelId: z.null().default(null), trackId: z.null().default(null), academyWide: z.literal(true).default(true), prefix: z.string().regex(/^[A-Z]{2,3}$/).nullable(), search: z.string().max(100), page: z.number().int().min(0).max(4000) }).parse(value);
    const { db, userId } = await contentCaller(input.academyId);
    const { data, error } = await db.rpc("get_content_coupon_batches", { p_academy_id: input.academyId, p_year_id: input.yearId ?? undefined, p_level_id: input.levelId ?? undefined, p_track_id: input.trackId ?? undefined, p_academy_wide: input.academyWide, p_prefix: input.prefix ?? undefined, p_search: input.search, p_offset: input.page * 25 });
    learningError(error);
    return { ...couponBatchPageSchema.parse(data), userId };
  });
}

export async function loadCouponBatch(value: unknown) {
  return contentResult(async () => {
    const input = academyInput.extend({ batchId: z.guid() }).parse(value);
    const { db, userId } = await contentCaller(input.academyId);
    const { data, error } = await db.rpc("get_content_coupon_batch", { p_academy_id: input.academyId, p_batch_id: input.batchId });
    learningError(error);
    return { ...couponBatchCodesSchema.parse(data), userId };
  });
}

export async function createCouponType(value: unknown) {
  return contentResult(async () => {
    const input = requestInput.merge(scopeInput).extend({ name: z.string().trim().min(1).max(80), prefix: prefixSchema }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { data, error } = await db.rpc("create_academy_coupon_type", { p_academy_id: input.academyId, p_year_id: input.yearId, p_name: input.name, p_prefix: input.prefix, p_request_id: input.requestId });
    learningError(error);
    return z.object({ id: z.guid() }).parse(data);
  });
}

export async function changeCouponPrefix(value: unknown) {
  return contentResult(async () => {
    const input = requestInput.merge(scopeInput).extend({ typeId: z.guid().nullable(), prefix: prefixSchema }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = input.typeId ? await db.rpc("change_content_coupon_prefix", { p_academy_id: input.academyId, p_type_id: input.typeId, p_prefix: input.prefix, p_request_id: input.requestId })
      : await db.rpc("change_academy_default_prefix", { p_academy_id: input.academyId, p_year_id: input.yearId, p_prefix: input.prefix, p_request_id: input.requestId });
    learningError(error);
  });
}

export async function generateCoupons(value: unknown) {
  return contentResult(async () => {
    const input = requestInput.merge(scopeInput).extend({ typeId: z.guid().nullable(), quantity: z.number().int().min(1).max(1000) }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { data, error } = input.typeId ? await db.rpc("generate_content_coupons", { p_academy_id: input.academyId, p_type_id: input.typeId, p_quantity: input.quantity, p_request_id: input.requestId })
      : await db.rpc("generate_academy_default_coupons", { p_academy_id: input.academyId, p_year_id: input.yearId, p_quantity: input.quantity, p_request_id: input.requestId });
    learningError(error);
    return couponBatchSchema.parse(data);
  });
}

export async function renameCouponType(value: unknown) {
  return contentResult(async () => {
    const input = requestInput.extend({ typeId: z.guid(), name: z.string().trim().min(1).max(80) }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("rename_content_coupon_type", { p_academy_id: input.academyId, p_type_id: input.typeId, p_name: input.name, p_request_id: input.requestId });
    learningError(error);
  });
}

export async function deleteCouponType(value: unknown) {
  return contentResult(async () => {
    const input = requestInput.extend({ typeId: z.guid() }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("delete_content_coupon_type", { p_academy_id: input.academyId, p_type_id: input.typeId, p_request_id: input.requestId });
    learningError(error);
  });
}

/** Sets a type's color (managers); a null type is the year's academy Regular, created on first use. */
export async function setCouponTypeColor(value: unknown) {
  return contentResult(async () => {
    const input = academyInput.merge(scopeInput).extend({ typeId: z.guid().nullable(), color: couponColorSchema.nullable() }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("set_content_coupon_type_color", { p_academy_id: input.academyId, p_type_id: input.typeId, p_year_id: input.yearId, p_color: input.color });
    learningError(error);
  });
}

/** Unused and still-uncopied codes per type of the open year, for the type tickets. */
export async function loadCouponStock(value: unknown) {
  return contentResult(async () => {
    const input = academyInput.extend({ yearId: z.guid() }).parse(value);
    const { db, userId } = await contentCaller(input.academyId);
    const { data, error } = await db.rpc("get_content_coupon_stock", { p_academy_id: input.academyId, p_year_id: input.yearId });
    learningError(error);
    return { stock: couponStockSchema.parse(data), userId };
  });
}

/**
 * Copies the next code of a type from the rotation every staff member shares (never-copied codes first). When every
 * unused code was copied this round it asks to reuse instead of changing anything; `reuse` starts a new round.
 */
export async function issueCoupon(value: unknown) {
  return contentResult(async (): Promise<CouponIssue> => {
    const input = requestInput.extend({ typeId: z.guid(), reuse: z.boolean() }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { data, error } = await db.rpc("issue_content_coupon", { p_academy_id: input.academyId, p_type_id: input.typeId, p_reuse: input.reuse, p_request_id: input.requestId });
    learningError(error);
    const issued = couponIssueSchema.parse(data);
    if ("reuse_required" in issued) return { reuseRequired: true, unused: issued.unused };
    return { reuseRequired: false, couponId: issued.coupon_id, batchId: issued.batch_id, label: formatCoupon(issued.code, issued.prefix), reused: issued.reused };
  });
}
