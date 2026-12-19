import "@tanstack/react-start/server-only";

import { z } from "zod";

import { parentReportHref } from "@/lib/routing";
import { createClient } from "@/lib/supabase/server";
import type { Authority } from "@/lib/supabase/authority";
import { academyMember } from "@/lib/supabase/membership";

import { isAcademyManager as canManageReportLinks } from "@/modules/academies/roles";
import {
  attendancePageSchema, isReportToken, linkStateSchema, parentReportSchema,
  type FamilyFailure, type FamilyResult, type ParentReport, type PublicReport, type ReportLinkState, type ReportPage,
} from "./types";

const MESSAGES: Record<string, string> = {
  forbidden: "You do not have permission to do this.",
  not_found: "This student record no longer exists.",
  archived_record: "Restore this student before creating a link.",
  year_unavailable: "Links can only be created in the open academic year.",
  validation: "Check the request and try again.",
  unavailable: "Couldn’t reach Edra. Check your connection and try again.",
};
const fail = (code: string): FamilyFailure => ({ ok: false, code: MESSAGES[code] ? code : "unavailable", message: MESSAGES[code] ?? MESSAGES.unavailable });
const fromDatabase = (error: { code?: string; message?: string }) => fail(error.code === "P0001" && error.message ? error.message : "unavailable");

const cursor = z.object({ before: z.iso.datetime({ offset: true }), beforeId: z.guid() }).nullable();
const staffInput = z.object({ academyId: z.guid(), recordId: z.guid() });

// Public reads. Nothing here logs: the token is the parent's only credential.
export async function getParentReport(token: unknown): Promise<PublicReport> {
  if (!isReportToken(token)) return { ok: false, reason: "unavailable" };
  const { data, error } = await (await createClient()).rpc("get_parent_report", { p_token: token });
  if (error) return { ok: false, reason: "error" };
  if (data === null) return { ok: false, reason: "unavailable" };
  const parsed = parentReportSchema.safeParse(data);
  return parsed.success ? { ok: true, report: parsed.data } : { ok: false, reason: "error" };
}

export async function getParentReportAttendance(token: unknown, page: unknown): Promise<ReportPage> {
  const at = cursor.safeParse(page);
  if (!isReportToken(token) || !at.success || !at.data) return { ok: false, reason: "unavailable" };
  const { data, error } = await (await createClient()).rpc("get_parent_report_attendance", { p_token: token, p_before: at.data.before, p_before_id: at.data.beforeId });
  if (error) return { ok: false, reason: "error" };
  const parsed = attendancePageSchema.safeParse(data);
  return data === null ? { ok: false, reason: "unavailable" } : parsed.success ? { ok: true, items: parsed.data.items } : { ok: false, reason: "error" };
}

// Staff preview: every active staff role of the academy.
export async function getStaffParentReportAs(authority: Authority | null | undefined, value: unknown): Promise<FamilyResult<ParentReport>> {
  const input = staffInput.safeParse(value);
  if (!input.success) return fail("validation");
  const actor = await academyMember(input.data.academyId, authority);
  if (!actor) return fail("forbidden");
  const { data, error } = await actor.db.rpc("get_staff_parent_report", { p_academy_id: input.data.academyId, p_record_id: input.data.recordId });
  if (error) return fromDatabase(error);
  const parsed = parentReportSchema.safeParse(data);
  return parsed.success ? { ok: true, data: parsed.data } : fail("unavailable");
}

export async function getStaffParentReportAttendanceAs(authority: Authority | null | undefined, value: unknown, page: unknown): Promise<ReportPage> {
  const input = staffInput.safeParse(value);
  const at = cursor.safeParse(page);
  if (!input.success || !at.success || !at.data) return { ok: false, reason: "unavailable" };
  const actor = await academyMember(input.data.academyId, authority);
  if (!actor) return { ok: false, reason: "unavailable" };
  const { data, error } = await actor.db.rpc("get_staff_parent_report_attendance", {
    p_academy_id: input.data.academyId, p_record_id: input.data.recordId, p_before: at.data.before, p_before_id: at.data.beforeId,
  });
  if (error) return { ok: false, reason: "error" };
  const parsed = attendancePageSchema.safeParse(data);
  return parsed.success ? { ok: true, items: parsed.data.items } : { ok: false, reason: "unavailable" };
}

// Link management: Owners, Head Admins and Admins. Every record that can open a report always has a link;
// the URL is built here so the client never assembles secrets.
const toLinkState = (data: unknown): ReportLinkState => {
  const state = linkStateSchema.parse(data);
  return { available: state.available, link: state.link && { url: parentReportHref(state.link.token), createdAt: state.link.createdAt } };
};

export async function getReportLinkAs(authority: Authority | null | undefined, value: unknown): Promise<FamilyResult<ReportLinkState>> {
  const input = staffInput.safeParse(value);
  if (!input.success) return fail("validation");
  const actor = await academyMember(input.data.academyId, authority);
  if (!actor || !canManageReportLinks(actor.role)) return fail("forbidden");
  const { data, error } = await actor.db.rpc("get_parent_report_link", { p_academy_id: input.data.academyId, p_record_id: input.data.recordId });
  if (error) return fromDatabase(error);
  try { return { ok: true, data: toLinkState(data) }; } catch { return fail("unavailable"); }
}

const changeInput = staffInput.extend({ action: z.enum(["create", "replace", "revoke"]) });
export async function changeReportLinkAs(authority: Authority | null | undefined, value: unknown): Promise<FamilyResult<ReportLinkState>> {
  const input = changeInput.safeParse(value);
  if (!input.success) return fail("validation");
  const actor = await academyMember(input.data.academyId, authority);
  if (!actor || !canManageReportLinks(actor.role)) return fail("forbidden");
  const { data, error } = await actor.db.rpc("change_parent_report_link", {
    p_academy_id: input.data.academyId, p_record_id: input.data.recordId, p_action: input.data.action,
  });
  if (error) return fromDatabase(error);
  try { return { ok: true, data: toLinkState(data) }; } catch { return fail("unavailable"); }
}

/** Cookie (web) entry point; the bearer API calls `getStaffParentReportAs` with the token's authority. */
export const getStaffParentReport = (value: unknown) => getStaffParentReportAs(undefined, value);

/** Cookie (web) entry point; the bearer API calls `getStaffParentReportAttendanceAs` with the token's authority. */
export const getStaffParentReportAttendance = (value: unknown, page: unknown) => getStaffParentReportAttendanceAs(undefined, value, page);

/** Cookie (web) entry point; the bearer API calls `getReportLinkAs` with the token's authority. */
export const getReportLink = (value: unknown) => getReportLinkAs(undefined, value);

/** Cookie (web) entry point; the bearer API calls `changeReportLinkAs` with the token's authority. */
export const changeReportLink = (value: unknown) => changeReportLinkAs(undefined, value);
