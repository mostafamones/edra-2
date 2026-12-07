import "@tanstack/react-start/server-only";

import { z } from "zod";

import { academyMember } from "@/lib/supabase/membership";

/** Replacement attendance: an explicit official recovery of a finalized mandatory absence. */
const MESSAGES: Record<string, string> = {
  forbidden: "You do not have permission to do this.",
  not_found: "That session is no longer available.",
  session_archived: "Archived sessions can’t record replacements.",
  year_unavailable: "Closed academic years are read-only.",
  student_not_found: "This student is no longer on the roster.",
  student_archived: "Restore this student before recording a replacement.",
  replacement_not_finalized: "Finalize this student as Present or Late here first.",
  original_not_absent: "That absence is no longer a finalized mandatory absence.",
  lessons_not_covered: "Choose lessons taught in both sessions.",
  already_recovered: "That absence is already recovered.",
  idempotency_conflict: "This request was already used for a different replacement. Try again.",
  validation: "Choose an absence and at least one lesson.",
  unavailable: "Couldn’t reach Edra. Check your connection and try again.",
};
export type ReplacementResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string };
const fail = (code: string) => ({ ok: false as const, code: MESSAGES[code] ? code : "unavailable", message: MESSAGES[code] ?? MESSAGES.unavailable });

const lesson = z.object({ id: z.string(), title: z.string() });
const replacementSchema = z.object({
  id: z.string(), recordId: z.string(), studentName: z.string(), originalSessionId: z.string(), originalTitle: z.string(),
  originalStartedAt: z.string(), replacementSessionId: z.string(), recordedAt: z.string(), recordedByName: z.string().nullable(),
  lessons: z.array(lesson), counted: z.boolean(),
});
const candidateSchema = z.object({ sessionId: z.string(), title: z.string(), startedAt: z.string(), lessons: z.array(lesson) });
export type Replacement = z.infer<typeof replacementSchema>;
export type ReplacementCandidate = z.infer<typeof candidateSchema>;

const sessionInput = z.object({ academyId: z.guid(), sessionId: z.guid() });

export async function listReplacements(value: unknown): Promise<ReplacementResult<Replacement[]>> {
  const input = sessionInput.safeParse(value);
  if (!input.success) return fail("validation");
  const actor = await academyMember(input.data.academyId);
  if (!actor) return fail("forbidden");
  const { data, error } = await actor.db.rpc("list_session_replacements", { p_academy_id: input.data.academyId, p_session_id: input.data.sessionId });
  if (error) return fail(error.code === "P0001" ? error.message : "unavailable");
  const parsed = z.object({ items: z.array(replacementSchema) }).safeParse(data);
  return parsed.success ? { ok: true, data: parsed.data.items } : fail("unavailable");
}

export async function listCandidates(value: unknown): Promise<ReplacementResult<ReplacementCandidate[]>> {
  const input = sessionInput.extend({ recordId: z.guid() }).safeParse(value);
  if (!input.success) return fail("validation");
  const actor = await academyMember(input.data.academyId);
  if (!actor) return fail("forbidden");
  const { data, error } = await actor.db.rpc("list_replacement_candidates", {
    p_academy_id: input.data.academyId, p_session_id: input.data.sessionId, p_record_id: input.data.recordId,
  });
  if (error) return fail(error.code === "P0001" ? error.message : "unavailable");
  const parsed = z.object({ items: z.array(candidateSchema) }).safeParse(data);
  return parsed.success ? { ok: true, data: parsed.data.items } : fail("unavailable");
}

const recordInput = sessionInput.extend({
  recordId: z.guid(), originalSessionId: z.guid(), lessonIds: z.array(z.guid()).min(1).max(50), key: z.guid(),
});
export async function recordReplacement(value: unknown): Promise<ReplacementResult<Replacement>> {
  const input = recordInput.safeParse(value);
  if (!input.success) return fail("validation");
  const actor = await academyMember(input.data.academyId);
  if (!actor) return fail("forbidden");
  const { data, error } = await actor.db.rpc("record_attendance_replacement", {
    p_academy_id: input.data.academyId, p_session_id: input.data.sessionId, p_record_id: input.data.recordId,
    p_original_session_id: input.data.originalSessionId, p_lesson_ids: input.data.lessonIds, p_idempotency_key: input.data.key,
  });
  if (error) return fail(error.code === "P0001" ? error.message : "unavailable");
  const parsed = z.object({ replacement: replacementSchema }).safeParse(data);
  return parsed.success ? { ok: true, data: parsed.data.replacement } : fail("unavailable");
}
