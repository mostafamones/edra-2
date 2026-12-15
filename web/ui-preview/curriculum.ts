import { applyMove, type CurriculumPlacement, type CurriculumSection } from "../src/modules/content/curriculum";
import type { CurriculumCommand } from "../src/modules/content/curriculum.server";
import type { ContentLesson } from "../src/modules/content/types";

/** Staff curriculum fixture: one program with nested sections. Moves persist in memory so the reload after a write keeps them. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const PROGRAM = id(10);
const at = "2026-10-20T10:00:00Z";
const lesson = (n: number, title: string, state: ContentLesson["state"] = "published"): ContentLesson => ({
  id: id(n), academy_id: "preview-academy", program_id: PROGRAM, created_by: "preview-staff", created_at: at, updated_at: at, version: 1, state,
  published_revision: state === "published" ? 1 : 0, published_version: state === "published" ? 1 : 0, review_requested_at: null,
  draft: { title, description: "", accessDays: 7, items: [] } as unknown as ContentLesson["draft"],
});
const section = (n: number, name: string): CurriculumSection => ({ id: id(n), program_id: PROGRAM, name, require_lesson_order: n === 101, created_by: "preview-staff", artwork: n === 101 ? "physics/atom" : null, artwork_color: null });
const place = (item: { lesson?: number; section?: number }, parent: number | null, position: number, optional = false): CurriculumPlacement => ({
  program_id: PROGRAM, lesson_id: item.lesson ? id(item.lesson) : null, section_id: item.section ? id(item.section) : null, parent_section_id: parent ? id(parent) : null, position, optional_review: optional,
});
const lessons = [lesson(1, "Welcome"), lesson(2, "Variables"), lesson(3, "Loops", "draft"), lesson(4, "Arrays · المصفوفات"), lesson(5, "Revision quiz"), lesson(6, "Final project", "draft")];
const sections = [section(100, "Unit 1 · Basics"), section(101, "Unit 2 · Collections"), section(102, "Practice")];
// Root: Welcome, Unit 1 [Variables, Loops, Practice [Revision quiz]], Unit 2 [Arrays], Final project.
const initial = [
  place({ lesson: 1 }, null, 0), place({ section: 100 }, null, 1), place({ section: 101 }, null, 2), place({ lesson: 6 }, null, 3),
  place({ lesson: 2 }, 100, 0), place({ lesson: 3 }, 100, 1), place({ section: 102 }, 100, 2), place({ lesson: 5 }, 102, 0, true),
  place({ lesson: 4 }, 101, 0),
];
let placements = initial;
let revision = 1;
export const moves: CurriculumCommand[] = [];

export function workspace(empty: boolean) {
  return {
    lessons: empty ? [] : lessons, sections: empty ? [] : sections, placements: empty ? [] : placements,
    programs: [{ id: PROGRAM, academy_id: "preview-academy", academic_year_id: "year", level_id: "secondary-2", track_id: null, curriculum_revision: revision, original_track_name: null }],
    years: [{ id: "year", start_year: 2026, closed_at: null }], levels: [{ level_id: "secondary-2", sort_order: 1 }], tracks: [], historicalTracks: [], trackYearLabels: [],
    levelNames: { "secondary-2": "Second Secondary" }, labelIds: {}, schedules: {}, userId: "preview-staff", manager: true,
  };
}

export async function changeCurriculum(command: CurriculumCommand) {
  moves.push(command);
  (window as unknown as { curriculumMoves: CurriculumCommand[] }).curriculumMoves = moves;
  if (command.kind === "artwork") {
    const section = sections.find(s => s.id === command.sectionId);
    if (section) Object.assign(section, { artwork: command.artwork, artwork_color: command.color });
    return { ok: true as const, value: ++revision };
  }
  if (command.kind !== "move" || command.position === null) return { ok: false as const, message: "Preview only. Changes are not saved." };
  placements = applyMove(placements, command.programId, command.itemId, { parentId: command.parentId, position: command.position });
  return { ok: true as const, value: ++revision };
}
const noWrite = async () => ({ ok: false as const, message: "Preview only. Changes are not saved." });
export const createScopedSection = noWrite;
export const setPlannedDate = noWrite;
export const setLessonArtwork = noWrite;
