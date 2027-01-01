import "@tanstack/react-start/server-only";
import { z } from "zod";
import { academyInstant } from "@/lib/academy-time";
import type { Authority } from "@/lib/supabase/authority";
import { contentCaller, contentError, contentResult, readLessonPublication } from "./data";

/** Lesson publication scheduling with an explicit caller (the MCP connection); web actions omit it for the cookie session. */
const scheduleResult = z.object({ state: z.enum(["pending", "published", "cancelled", "stopped"]), generation: z.number().int(), scheduledFor: z.string() });
export async function loadLessonPublicationAs(academyId: string, lessonId: string, authority?: Authority | null) { return contentResult(() => readLessonPublication(academyId, lessonId, authority)); }
export async function scheduleLessonPublicationAs(value: unknown, authority?: Authority | null) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), lessonId: z.guid(), date: z.string(), time: z.string(), generation: z.number().int().nonnegative() }).parse(value);
    const at = academyInstant(input.date, input.time);
    if (!at) throw new Error("That date or time doesn’t exist in Cairo time.");
    const { db } = await contentCaller(input.academyId, authority);
    const { data, error } = await db.rpc("schedule_content_publication", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_at: at, p_generation: input.generation });
    contentError(error);
    return scheduleResult.parse(data);
  });
}
export async function cancelLessonPublicationAs(value: unknown, authority?: Authority | null) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), lessonId: z.guid(), generation: z.number().int().positive() }).parse(value);
    const { db } = await contentCaller(input.academyId, authority);
    const { data, error } = await db.rpc("cancel_content_publication", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_generation: input.generation });
    contentError(error);
    return scheduleResult.parse(data);
  });
}
