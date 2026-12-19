import "@tanstack/react-start/server-only";
import { z } from "zod";
import type { Authority } from "@/lib/supabase/authority";
import { contentCaller, contentError } from "./data";

/** Existing assignments and exams that can attach to this lesson (the save/publication compatibility check), all pages. */
export async function readAssessmentOptions(academyId: string, lessonId: string, authority?: Authority | null) {
  z.guid().parse(lessonId); const { db } = await contentCaller(academyId, authority);
  const all = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await db.rpc("content_assessment_options", { p_academy_id: academyId, p_lesson_id: lessonId, p_offset: offset, p_limit: 100 });
    contentError(error);
    const rows = z.array(z.object({ id: z.guid(), title: z.string(), kind: z.enum(["assignment", "exam"]) })).parse(data);
    all.push(...rows);
    if (rows.length < 100) return all;
  }
}
