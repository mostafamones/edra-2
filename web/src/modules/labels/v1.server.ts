import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, readJson, type ApiErrorCode } from "@/lib/api/http";
import { academyMember } from "@/lib/supabase/membership";
import { MAX_LABEL_TARGETS } from "@/modules/students/records/label-limits";
import { labelFailureFromDatabase } from "./errors";
import { LABEL_DOMAINS, type LabelErrorCode } from "./types";
import { toLabels } from "./validation";

const LABEL_CODES: Record<LabelErrorCode, ApiErrorCode> = {
  validation: "INVALID_REQUEST", forbidden: "FORBIDDEN", not_found: "NOT_FOUND", label_not_found: "NOT_FOUND", duplicate_name: "INVALID_REQUEST", unavailable: "INTERNAL",
};

/** GET /api/v1/academies/{academyId}/labels?domain= — one domain's label catalog (assessments, content, students, questions), sorted as the web. */
export async function labelsResponse(context: StaffApiContext, academyId: string, params: URLSearchParams) {
  const domain = params.get("domain");
  if (!z.guid().safeParse(academyId).success || !(LABEL_DOMAINS as readonly (string | null)[]).includes(domain)) {
    return apiError(context, "INVALID_REQUEST", { message: `Send domain: ${LABEL_DOMAINS.join(", ")}.` });
  }
  const caller = await academyMember(academyId, context.authority);
  if (!caller) return apiError(context, "FORBIDDEN");
  const { data, error } = await caller.db.from("labels").select("id, name, color").match({ academy_id: academyId, domain: domain! });
  if (error) return apiError(context, "INTERNAL");
  return apiJson(context, { labels: toLabels(data) });
}

/** Runs one label command as the bearer caller; the database re-checks membership, role and tenant. */
async function labelCommand<T>(context: StaffApiContext, academyId: string, run: (db: NonNullable<Awaited<ReturnType<typeof academyMember>>>["db"]) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>, answer: (data: unknown) => T) {
  const caller = await academyMember(academyId, context.authority);
  if (!caller) return apiError(context, "FORBIDDEN");
  const { data, error } = await run(caller.db);
  if (error) {
    const failure = labelFailureFromDatabase(error);
    return apiError(context, LABEL_CODES[failure.code], { message: failure.message });
  }
  return apiJson(context, answer(data));
}

const studentBody = z.object({ record_ids: z.array(z.guid()).min(1).max(MAX_LABEL_TARGETS), label_id: z.guid(), applied: z.boolean() }).strict();

/**
 * POST /api/v1/academies/{academyId}/students/labels — applies or removes one label on annual records
 * (`set_student_records_label`, the web's command): the desired state, all-or-nothing. Any active staff member.
 */
export async function setStudentLabelResponse(context: StaffApiContext, request: Request, academyId: string) {
  const body = studentBody.safeParse(await readJson(request));
  if (!z.guid().safeParse(academyId).success || !body.success) return apiError(context, "INVALID_REQUEST", { message: "Send record_ids, label_id and applied." });
  const recordIds = [...new Set(body.data.record_ids.map((id) => id.toLowerCase()))];
  return labelCommand(context, academyId,
    (db) => db.rpc("set_student_records_label", { p_academy_id: academyId, p_record_ids: recordIds, p_label_id: body.data.label_id, p_applied: body.data.applied }),
    (data) => ({ changed: z.number().int().parse(data) }));
}

const lessonBody = z.object({ lesson_id: z.guid(), label_id: z.guid(), applied: z.boolean() }).strict();

/** POST /api/v1/academies/{academyId}/lessons/labels — applies or removes one label on one lesson (`set_content_lesson_label`). Answers its label ids. */
export async function setLessonLabelResponse(context: StaffApiContext, request: Request, academyId: string) {
  const body = lessonBody.safeParse(await readJson(request));
  if (!z.guid().safeParse(academyId).success || !body.success) return apiError(context, "INVALID_REQUEST", { message: "Send lesson_id, label_id and applied." });
  return labelCommand(context, academyId,
    (db) => db.rpc("set_content_lesson_label", { p_academy_id: academyId, p_lesson_id: body.data.lesson_id, p_label_id: body.data.label_id, p_applied: body.data.applied }),
    (data) => ({ label_ids: z.array(z.string()).parse(data) }));
}
