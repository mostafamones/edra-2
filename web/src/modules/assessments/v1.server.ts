import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, readJson, type ApiErrorCode } from "@/lib/api/http";
import { academyMember } from "@/lib/supabase/membership";
import { labelFailureFromDatabase } from "@/modules/labels/errors";
import type { LabelErrorCode } from "@/modules/labels/types";
import { toLabels } from "@/modules/labels/validation";
import { ASSESSMENT_TYPES, DEFAULT_STATUSES, STATUS_KEYS } from "./types";

const intParam = (value: string | null, fallback: number, min: number, max: number): number | null => {
  if (value === null) return fallback;
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
};

/**
 * GET /api/v1/academies/{academyId}/assessments?type=&status=&q=&limit=&offset= — the web Assessments list for
 * bearer clients: assignments and exams in one newest-first order across years, with marked and audience counts,
 * audience, parts and labels. `type` is `assignment` or `exam` (both when absent); `status` repeats type-qualified
 * keys such as `assignment:active` or `exam:open` (everything but archived when absent). The RPC checks membership.
 */
export async function assessmentsResponse(context: StaffApiContext, academyId: string, params: URLSearchParams) {
  const type = params.get("type");
  const statuses = params.getAll("status");
  const limit = intParam(params.get("limit"), 50, 1, 100);
  const offset = intParam(params.get("offset"), 0, 0, 100000);
  const search = (params.get("q") ?? "").trim().slice(0, 100);
  if (!z.guid().safeParse(academyId).success || limit === null || offset === null
    || (type !== null && !(ASSESSMENT_TYPES as readonly string[]).includes(type))
    || statuses.some((key) => !(STATUS_KEYS as readonly string[]).includes(key))) {
    return apiError(context, "INVALID_REQUEST");
  }
  const caller = await academyMember(academyId, context.authority);
  if (!caller) return apiError(context, "FORBIDDEN");
  const { data, error } = await caller.db.rpc("list_assessments", {
    p_academy_id: academyId,
    p_academic_year_id: null as unknown as string,
    p_types: type ? [type] : [...ASSESSMENT_TYPES],
    p_search: search,
    p_audience: null as unknown as string,
    p_level_id: null as unknown as string,
    p_track_id: null as unknown as string,
    p_group_id: null as unknown as string,
    p_statuses: statuses.length ? statuses : [...DEFAULT_STATUSES],
    p_label_ids: [],
    p_unlabeled: false,
    p_sort: "newest",
    p_group: "none",
    p_limit: limit,
    p_offset: offset,
  });
  if (error) return apiError(context, "INTERNAL");
  if (data === null) return apiError(context, "FORBIDDEN");
  // The RPC already answers in the API's snake_case shape (the web maps it with `toAssessmentPage`).
  return apiJson(context, data);
}

/** GET /api/v1/academies/{academyId}/assessments/labels — the academy's assessment label catalog, sorted as the web. */
export async function assessmentLabelsResponse(context: StaffApiContext, academyId: string) {
  if (!z.guid().safeParse(academyId).success) return apiError(context, "INVALID_REQUEST");
  const caller = await academyMember(academyId, context.authority);
  if (!caller) return apiError(context, "FORBIDDEN");
  const { data, error } = await caller.db.from("labels").select("id, name, color").match({ academy_id: academyId, domain: "assessments" });
  if (error) return apiError(context, "INTERNAL");
  return apiJson(context, { labels: toLabels(data) });
}

const labelBody = z.object({ type: z.enum(ASSESSMENT_TYPES), assessment_id: z.guid(), label_id: z.guid(), applied: z.boolean() }).strict();
const LABEL_CODES: Record<LabelErrorCode, ApiErrorCode> = {
  validation: "INVALID_REQUEST", forbidden: "FORBIDDEN", not_found: "NOT_FOUND", label_not_found: "NOT_FOUND", duplicate_name: "INVALID_REQUEST", unavailable: "INTERNAL",
};

/**
 * POST /api/v1/academies/{academyId}/assessments/labels — applies or removes one label on one assignment or exam
 * (`set_assessment_label`, the web's command): the desired state, so a retry repeats harmlessly. Any active staff
 * member. Answers the assessment's label ids.
 */
export async function setAssessmentLabelResponse(context: StaffApiContext, request: Request, academyId: string) {
  const body = labelBody.safeParse(await readJson(request));
  if (!z.guid().safeParse(academyId).success || !body.success) return apiError(context, "INVALID_REQUEST", { message: "Send type, assessment_id, label_id and applied." });
  const caller = await academyMember(academyId, context.authority);
  if (!caller) return apiError(context, "FORBIDDEN");
  const { type, assessment_id, label_id, applied } = body.data;
  const { data, error } = await caller.db.rpc("set_assessment_label", { p_academy_id: academyId, p_type: type, p_assessment_id: assessment_id, p_label_id: label_id, p_applied: applied });
  if (error) {
    const failure = labelFailureFromDatabase(error);
    return apiError(context, LABEL_CODES[failure.code], { message: failure.message });
  }
  return apiJson(context, { label_ids: z.array(z.string()).parse(data) });
}
