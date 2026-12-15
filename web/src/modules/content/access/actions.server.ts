import "@tanstack/react-start/server-only";
import { z } from "zod";
import { contentCaller, contentResult } from "../data";
import { learningCaller, readAccessHistory, readAccessWorkspace, readLearningLesson } from "./data";
import { authorizeLearningMaterial, extendLearningAccess, redeemLearningCoupon } from "./student";
import { grantReceiptSchema, learningError, requestInput, staffGrantInput } from "./types";

export async function loadAccessWorkspace(value: unknown) { return contentResult(() => readAccessWorkspace(value)); }
export async function loadAccessHistory(value: unknown) { return contentResult(() => readAccessHistory(value)); }
export async function loadLearningLesson(value: unknown) { return contentResult(() => readLearningLesson(value)); }
export async function grantLessonAccess(value: unknown) {
  return contentResult(async () => {
    const input = staffGrantInput.parse(value);
    const { db } = await contentCaller(input.academyId);
    const { data, error } = await db.rpc("confirm_content_access", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_record_id: input.recordId, p_request_id: input.requestId,
      p_expected_grant_id: input.expectedGrantId!, p_expected_revision: input.expectedRevision,
      ...(input.extensionHours === undefined ? {} : { p_extension_hours: input.extensionHours }) });
    learningError(error); return grantReceiptSchema.parse(data);
  });
}
export async function revokeLessonAccess(value: unknown) {
  return contentResult(async () => {
    const input = requestInput.extend({ recordId: z.guid(), grantId: z.guid(), reason: z.string().trim().min(1).max(1000) }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("revoke_content_access", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_record_id: input.recordId, p_request_id: input.requestId, p_grant_id: input.grantId, p_reason: input.reason });
    learningError(error);
  });
}
export async function redeemLessonCode(value: unknown) {
  return contentResult(async () => redeemLearningCoupon(value, await learningCaller()));
}
export async function extendMyLessonAccess(value: unknown) {
  return contentResult(async () => extendLearningAccess(value, await learningCaller()));
}
export async function openLearningMaterial(value: unknown) {
  return contentResult(async () => authorizeLearningMaterial(value, await learningCaller()));
}
