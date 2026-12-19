import "@tanstack/react-start/server-only";
import { z } from "zod";
import { cookieAuthority, type Authority } from "@/lib/supabase/authority";
import { contentCaller } from "../data";
import { ACCESS_PAGE_SIZE, CURRICULUM_PAGE_SIZE, curriculumArtworkSchema, curriculumSchema, lessonPlaceSchema, accessFilterSchema, historySchema, learningError, learningLessonSchema, lessonInput, workspaceSchema } from "./types";

export async function learningCaller() {
  const caller = await cookieAuthority();
  if (!caller) throw new Error("Sign in to continue.");
  return caller;
}
/**
 * Student reads run as the cookie session by default; the student bearer API passes its verified authority so
 * the same database reads authorize the token's user.
 */
/** The caller's lessons in curriculum order: `mine` keeps held access, `all` adds eligible and upcoming lessons. */
export async function readLessonCurriculum(value: unknown, authority?: Authority) {
  const input = z.object({ academyId: z.guid(), scope: z.enum(["mine", "all"]), search: z.string().max(100).default(""), page: z.number().int().min(0).max(500).default(0) }).parse(value);
  const caller = authority ?? await learningCaller();
  const { data, error } = await caller.db.rpc("list_my_lesson_curriculum", { p_academy_id: input.academyId, p_scope: input.scope, p_search: input.search,
    p_offset: input.page * CURRICULUM_PAGE_SIZE, p_limit: CURRICULUM_PAGE_SIZE });
  learningError(error);
  return curriculumSchema.parse(data);
}
/** Where a visible published lesson sits: its path, the next lesson in authored order and any required-order blocker. */
export async function readLessonPlace(value: unknown, authority?: Authority) {
  const input = lessonInput.parse(value);
  const caller = authority ?? await learningCaller();
  const { data, error } = await caller.db.rpc("get_my_lesson_place", { p_academy_id: input.academyId, p_lesson_id: input.lessonId });
  learningError(error);
  return lessonPlaceSchema.parse(data);
}
export async function readLearningLesson(value: unknown, authority?: Authority) {
  const input = lessonInput.parse(value);
  const caller = authority ?? await learningCaller();
  const { data, error } = await caller.db.rpc("get_my_content_lesson", { p_academy_id: input.academyId, p_lesson_id: input.lessonId });
  learningError(error);
  return { lesson: learningLessonSchema.parse(data), userId: caller.userId };
}
/** Artwork ids the caller's lesson library may show in a scope: academy banner, visible ancestor sections and visible published lessons. */
export async function readCurriculumArtwork(value: unknown, authority?: Authority) {
  const input = z.object({ academyId: z.guid(), scope: z.enum(["mine", "all"]) }).parse(value);
  const caller = authority ?? await learningCaller();
  const { data, error } = await caller.db.rpc("list_my_curriculum_artwork", { p_academy_id: input.academyId, p_scope: input.scope });
  learningError(error);
  return curriculumArtworkSchema.parse(data);
}
export async function readAccessWorkspace(value: unknown) {
  const input = lessonInput.extend({ search: z.string().max(100).default(""), recordPage: z.number().int().min(0).max(10000).default(0), statuses: z.array(accessFilterSchema).max(6).default([]) }).parse(value);
  const { db } = await contentCaller(input.academyId);
  const { data, error } = await db.rpc("get_content_access_workspace", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_search: input.search,
    p_record_offset: input.recordPage * ACCESS_PAGE_SIZE, p_record_limit: ACCESS_PAGE_SIZE, p_statuses: input.statuses });
  learningError(error); return workspaceSchema.parse(data);
}
export async function readAccessHistory(value: unknown) {
  const input = lessonInput.extend({ recordId: z.guid() }).parse(value);
  const { db } = await contentCaller(input.academyId);
  const { data, error } = await db.rpc("get_content_access_history", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_record_id: input.recordId });
  learningError(error); return historySchema.parse(data);
}
