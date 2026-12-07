import "@tanstack/react-start/server-only";
import { z } from "zod";
import { cookieAuthority } from "@/lib/supabase/authority";
import { contentCaller } from "../data";
import { ACCESS_PAGE_SIZE, accessFilterSchema, historySchema, learningError, learningListSchema, learningLessonSchema, lessonInput, workspaceSchema } from "./types";

export async function learningCaller() {
  const caller = await cookieAuthority();
  if (!caller) throw new Error("Sign in to continue.");
  return caller;
}
export async function readLearningList(value: unknown) {
  const input = z.object({
    academyId: z.guid(), page: z.number().int().min(0).max(4166).default(0), search: z.string().max(100).default(""),
    // My courses keeps lessons with active or expired access; Discover keeps every eligible release.
    scope: z.enum(["discover", "courses"]).default("discover"),
    // Lessons with any of these fields; none keeps all.
    fields: z.array(z.guid()).max(100).default([]),
    groupByField: z.boolean().default(false),
  }).parse(value);
  const caller = await learningCaller();
  const { data, error } = await caller.db.rpc("list_my_content_lessons", {
    p_academy_id: input.academyId, p_offset: input.page * 24, p_limit: 24, p_search: input.search,
    p_scope: input.scope, p_fields: input.fields, p_group_by_field: input.groupByField,
  });
  learningError(error);
  return { page: learningListSchema.parse(data), userId: caller.userId };
}
export async function readLearningLesson(value: unknown) {
  const input = lessonInput.parse(value);
  const caller = await learningCaller();
  const { data, error } = await caller.db.rpc("get_my_content_lesson", { p_academy_id: input.academyId, p_lesson_id: input.lessonId });
  learningError(error);
  return { lesson: learningLessonSchema.parse(data), userId: caller.userId };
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
