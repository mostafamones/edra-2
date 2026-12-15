import "@tanstack/react-start/server-only";
import { z } from "zod";

import { artworkColorSchema, artworkIdSchema } from "@/lib/artwork/schema";
import { contentCaller, contentError, contentResult } from "./data";

const base = { academyId: z.guid(), programId: z.guid(), revision: z.number().int().min(0) };
const place = { parentId: z.guid().nullable(), position: z.number().int().min(0).nullable() };
/** Every curriculum command names the program and the revision its tree was read at. */
export const curriculumCommand = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("section"), ...base, ...place, sectionId: z.guid(), name: z.string().trim().min(1).max(200) }),
  z.object({ kind: z.literal("lesson"), ...base, ...place, lessonId: z.guid(), title: z.string().trim().min(1).max(200) }),
  z.object({ kind: z.literal("move"), ...base, ...place, itemKind: z.enum(["lesson", "section"]), itemId: z.guid() }),
  z.object({ kind: z.literal("update"), ...base, sectionId: z.guid(), name: z.string().trim().min(1).max(200).nullable(), requireLessonOrder: z.boolean().nullable() }),
  z.object({ kind: z.literal("review"), ...base, lessonId: z.guid(), optional: z.boolean() }),
  /** Sets or clears a section's artwork; a color needs an artwork. */
  z.object({ kind: z.literal("artwork"), ...base, sectionId: z.guid(), artwork: artworkIdSchema.nullable(), color: artworkColorSchema })
    .refine(value => value.artwork !== null || value.color === null, { message: "A color needs an artwork", path: ["color"] }),
]);
export type CurriculumCommand = z.infer<typeof curriculumCommand>;

/** Runs one placement command; resolves to the program's new revision. A stale revision fails with curriculum_conflict's message. */
export async function changeCurriculum(value: unknown) {
  return contentResult(async () => {
    const input = curriculumCommand.parse(value);
    const { db } = await contentCaller(input.academyId);
    const scope = { p_academy_id: input.academyId, p_program_id: input.programId, p_expected_revision: input.revision };
    const { data, error } = input.kind === "section"
      ? await db.rpc("create_curriculum_section", { ...scope, p_section_id: input.sectionId, p_name: input.name, p_parent_id: input.parentId!, p_position: input.position! })
      : input.kind === "lesson"
        ? await db.rpc("create_curriculum_lesson", { ...scope, p_lesson_id: input.lessonId, p_title: input.title, p_parent_id: input.parentId!, p_position: input.position! })
        : input.kind === "move"
          ? await db.rpc("move_curriculum_item", { ...scope, p_item_kind: input.itemKind, p_item_id: input.itemId, p_parent_id: input.parentId!, p_position: input.position! })
          : input.kind === "update"
            ? await db.rpc("update_curriculum_section", { ...scope, p_section_id: input.sectionId, p_name: input.name!, p_require_lesson_order: input.requireLessonOrder! })
            : input.kind === "artwork"
              ? await db.rpc("set_curriculum_section_artwork", { ...scope, p_section_id: input.sectionId, p_artwork: input.artwork!, p_color: input.color! })
              : await db.rpc("set_curriculum_optional_review", { ...scope, p_lesson_id: input.lessonId, p_optional: input.optional });
    contentError(error);
    return z.object({ revision: z.number().int() }).parse(data).revision;
  });
}

/** Adds a section at the end of a year/grade/track program's root, creating the program on first use. A retry with the same id repeats harmlessly. */
export async function createScopedSection(value: unknown) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), yearId: z.guid(), levelId: z.string().min(1), trackId: z.guid().nullable(), sectionId: z.guid(), name: z.string().trim().min(1).max(200) }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const opened = await db.rpc("open_content_program", { p_academy_id: input.academyId, p_year_id: input.yearId, p_level_id: input.levelId, p_track_id: input.trackId! });
    contentError(opened.error);
    const program = z.object({ programId: z.guid(), revision: z.number().int() }).parse(opened.data);
    const { error } = await db.rpc("create_curriculum_section", { p_academy_id: input.academyId, p_program_id: program.programId, p_expected_revision: program.revision,
      p_section_id: input.sectionId, p_name: input.name, p_parent_id: null!, p_position: null! });
    contentError(error);
  });
}

/** Sets the lesson's own artwork and color, or clears both (null) so it follows its sections again. */
export async function setLessonArtwork(value: unknown) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), lessonId: z.guid(), artwork: artworkIdSchema.nullable(), color: artworkColorSchema })
      .refine(v => v.artwork !== null || v.color === null, { message: "A color needs an artwork", path: ["color"] }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("set_content_lesson_artwork", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_artwork: input.artwork!, p_color: input.color! });
    contentError(error);
  });
}

/** A never-published lesson's private planned publication date; null clears it. It schedules nothing. */
export async function setPlannedDate(value: unknown) {
  return contentResult(async () => {
    const input = z.object({ academyId: z.guid(), lessonId: z.guid(), date: z.iso.date().nullable() }).parse(value);
    const { db } = await contentCaller(input.academyId);
    const { error } = await db.rpc("set_content_lesson_planned_date", { p_academy_id: input.academyId, p_lesson_id: input.lessonId, p_date: input.date! });
    contentError(error);
  });
}
