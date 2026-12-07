import "@tanstack/react-start/server-only";
import { z } from "zod";
import { academyInstant } from "@/lib/academy-time";
import { contentCaller, contentError, contentResult, readContentLesson, readContentWorkspace, readReuseSources, readLessonHistory, readLessonPublication } from "./data";
import { documentSchema } from "./types";

export async function loadWorkspace(academyId: string) { return readContentWorkspace(academyId); }
export async function loadLesson(academyId: string, lessonId: string) { return readContentLesson(academyId, lessonId); }
export async function loadLessonHistory(academyId: string, lessonId: string) { return contentResult(() => readLessonHistory(academyId, lessonId)); }

/** One background request; client Server Actions are dispatched sequentially by Next.js. */
export async function loadLessonPanels(academyId: string, lessonId: string) {
  const [history, assessments, sources] = await Promise.all([
    loadLessonHistory(academyId, lessonId),
    contentResult(() => assessmentOptions(academyId, lessonId)),
    contentResult(() => readReuseSources(academyId, lessonId)),
  ]);
  return { history, assessments, sources };
}
const scopeSchema = z.object({ academyId: z.guid(), yearId: z.guid(), levelId: z.string().min(1), trackId: z.guid().nullable(), lessonId: z.guid() });
export async function createLesson(value: unknown) {
  return contentResult(async () => {
  const input = scopeSchema.extend({ title: z.string().trim().min(1).max(200) }).parse(value);
  const { db } = await contentCaller(input.academyId);
  const { error } = await db.rpc("create_content_lesson", { p_academy_id: input.academyId, p_year_id: input.yearId, p_level_id: input.levelId, p_track_id: input.trackId!, p_lesson_id: input.lessonId, p_title: input.title });
  contentError(error); return input.lessonId;
  });
}
export async function saveLesson(value: unknown) {
  return contentResult(async () => {
  const input = z.object({ academyId: z.guid(), lessonId: z.guid(), version: z.number().int().positive(), document: documentSchema }).parse(value);
  const { db } = await contentCaller(input.academyId);
  const { error } = await db.rpc("save_content_lesson", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_version: input.version, p_document: input.document }); contentError(error);
  });
}
export async function changeLesson(value: unknown) {
  return contentResult(async () => {
  const input = z.object({ academyId: z.guid(), lessonId: z.guid(), version: z.number().int().positive(), action: z.enum(["submit", "publish", "archive", "restore", "feedback", "request_changes"]), feedback: z.string().max(5000).default("") }).parse(value);
  const { db } = await contentCaller(input.academyId);
  const { error } = await db.rpc("change_content_lesson", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_version: input.version, p_action: input.action, p_feedback: input.feedback }); contentError(error);
  });
}
export async function saveLessonVersion(value: unknown) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), lessonId: z.guid(), version: z.number().int().positive() }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("save_content_draft_version", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_version: input.version });
    contentError(error);
  });
}
export async function publishLessonEdits(value: unknown) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), lessonId: z.guid(), version: z.number().int().positive(), document: documentSchema }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("publish_content_edits", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_version: input.version, p_document: input.document });
    contentError(error);
  });
}
const scheduleResult = z.object({ state: z.enum(["pending", "published", "cancelled", "stopped"]), generation: z.number().int(), scheduledFor: z.string() });
export async function loadLessonPublication(academyId: string, lessonId: string) { return contentResult(() => readLessonPublication(academyId, lessonId)); }
export async function scheduleLessonPublication(value: unknown) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), lessonId: z.guid(), date: z.string(), time: z.string(), generation: z.number().int().nonnegative() }).parse(value);
    const at = academyInstant(input.date, input.time);
    if (!at) throw new Error("That date or time doesn’t exist in Cairo time.");
    const { db } = await contentCaller(input.academyId);
    const { data, error } = await db.rpc("schedule_content_publication", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_at: at, p_generation: input.generation });
    contentError(error);
    return scheduleResult.parse(data);
  });
}
export async function cancelLessonPublication(value: unknown) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), lessonId: z.guid(), generation: z.number().int().positive() }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { data, error } = await db.rpc("cancel_content_publication", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_generation: input.generation });
    contentError(error);
    return scheduleResult.parse(data);
  });
}
export async function copyLesson(value: unknown) {
  return contentResult(async () => {
  const input = scopeSchema.extend({ sourceId: z.guid() }).parse(value);
  const { db } = await contentCaller(input.academyId);
  const { error } = await db.rpc("copy_content_lesson", { p_academy_id: input.academyId, p_source_id: input.sourceId, p_year_id: input.yearId, p_level_id: input.levelId, p_track_id: input.trackId!, p_lesson_id: input.lessonId }); contentError(error); return input.lessonId;
  });
}
export async function assessmentOptions(academyId: string, lessonId: string) {
  z.guid().parse(lessonId); const { db } = await contentCaller(academyId);
  const all = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await db.rpc("content_assessment_options", { p_academy_id: academyId, p_lesson_id: lessonId, p_offset: offset, p_limit: 100 });
    contentError(error);
    const rows = z.array(z.object({ id: z.guid(), title: z.string(), kind: z.enum(["assignment", "exam"]) })).parse(data);
    all.push(...rows);
    if (rows.length < 100) return all;
  }
}

export async function reuseMaterial(value: unknown) {
  return contentResult(async () => {
  const input = z.object({ academyId: z.guid(), lessonId: z.guid(), version: z.number().int().positive(), sourceId: z.guid(), itemId: z.guid() }).parse(value);
  const { db } = await contentCaller(input.academyId);
  const { error } = await db.rpc("copy_content_material", { p_academy_id: input.academyId, p_source_id: input.sourceId, p_item_id: input.itemId, p_target_id: input.lessonId, p_version: input.version }); contentError(error);
  });
}
export async function createAttachedAssessment(value: unknown) {
  return contentResult(async () => {
  const input = z.object({ academyId: z.guid(), lessonId: z.guid(), version: z.number().int().positive(), kind: z.enum(["assignment", "exam"]), title: z.string().trim().min(1).max(200) }).parse(value);
  const { db } = await contentCaller(input.academyId);
  const { data, error } = await db.rpc("create_content_assessment", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_version: input.version, p_kind: input.kind, p_title: input.title }); contentError(error); return data!;
  });
}
