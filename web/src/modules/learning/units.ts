import { knownArtworkId } from "@/lib/artwork/schema";
import type { Curriculum, CurriculumArtwork, CurriculumLesson } from "@/modules/content/server";

/**
 * The student lesson library and unit page, built from the trusted curriculum read. A unit is a top-level
 * curriculum section (an academic chapter such as Unit 1); lessons placed at a program root have no unit and
 * appear in the library on their own. Everything here projects rows the database already authorized: it
 * never widens visibility, and an upcoming lesson keeps only its title, place and scheduled time.
 */

export type Artwork = { id: string; color: string | null } | null;
export type LessonState = "upcoming" | "revoked" | "expired" | "locked" | "completed" | "resume" | "start";
export type LockReason = "access" | "lesson_order";
type Published = Extract<CurriculumLesson, { upcoming: null }>;
type Progress = { items: { completed: boolean; watchedSeconds?: number }[]; completed: number; total: number };

/** Every page of one academy's curriculum read, in authored order. */
export type MergedCurriculum = { lessons: CurriculumLesson[]; resumeId: string | null; spotlightExpand: string[]; truncated: boolean };

export function mergeCurriculum(pages: readonly Curriculum[], truncated: boolean): MergedCurriculum {
  // Offset reads can overlap when the curriculum changes between requests.
  const seen = new Set<string>();
  const rows = pages.flatMap((page) => page.lessons);
  const lessons = rows.filter(({ id }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return {
    lessons,
    resumeId: pages.find((page) => page.resume)?.resume?.id ?? null,
    // The read fills `expand` only on the page that holds the spotlight lesson.
    spotlightExpand: pages.map((page) => page.spotlight?.expand ?? []).find((expand) => expand.length > 0) ?? [],
    truncated: truncated || rows.length !== lessons.length || pages.some((page) => page.total !== lessons.length),
  };
}

/** Complete means every published explanation video watched and every attached assessment submitted. */
export function lessonComplete(progress: Progress | undefined) {
  return !!progress && progress.total > 0 && progress.completed >= progress.total;
}

function lessonStarted(progress: Progress | undefined) {
  return progress?.items.some((item) => item.completed || (item.watchedSeconds ?? 0) > 0) ?? false;
}

/**
 * One state per lesson: access first (revoked, expired, never granted), then the required-order gate, then
 * progress. Progress never grants access, so a completed lesson whose access expired reads `expired`.
 */
export function lessonState(lesson: { upcoming: unknown; access?: Published["access"]; progress?: Progress; blocker?: Published["blocker"] }):
  { state: LessonState; lockReason: LockReason | null } {
  if (lesson.upcoming || !lesson.access) return { state: "upcoming", lockReason: null };
  if (lesson.access.status === "revoked") return { state: "revoked", lockReason: null };
  if (lesson.access.status === "expired") return { state: "expired", lockReason: null };
  if (lesson.access.status === "locked") return { state: "locked", lockReason: "access" };
  if (lesson.blocker) return { state: "locked", lockReason: "lesson_order" };
  if (lessonComplete(lesson.progress)) return { state: "completed", lockReason: null };
  return { state: lessonStarted(lesson.progress) ? "resume" : "start", lockReason: null };
}

/** Known catalog artwork from the caller-scoped artwork read; unknown ids render as no artwork. */
export function artworkIndex(read: CurriculumArtwork | null) {
  const known = (ref: { artwork: string; color: string | null } | null | undefined): Artwork => {
    const id = knownArtworkId(ref?.artwork);
    return id ? { id, color: ref?.color ?? null } : null;
  };
  return {
    academy: known(read?.academy),
    sections: new Map((read?.sections ?? []).flatMap((ref) => { const art = known(ref); return art ? [[ref.id, art] as const] : []; })),
    lessons: new Map((read?.lessons ?? []).flatMap((ref) => { const art = known(ref); return art ? [[ref.id, art] as const] : []; })),
  };
}
export type ArtworkIndex = ReturnType<typeof artworkIndex>;

export type LessonCounts = { completed: number; total: number; upcoming: number };
function counts(lessons: readonly CurriculumLesson[]): LessonCounts {
  const published = lessons.filter((lesson): lesson is Published => lesson.upcoming === null);
  return { completed: published.filter((lesson) => lessonComplete(lesson.progress)).length, total: published.length, upcoming: lessons.length - published.length };
}

export type LessonRow = {
  kind: "lesson"; id: string; title: string; state: LessonState; lockReason: LockReason | null;
  /** The earlier required lesson, or nulls when it is one the student cannot see. Only with `lesson_order`. */
  blocker: { lessonId: string | null; title: string | null } | null;
  access: { status: Published["access"]["status"]; expiresAt: string | null } | null;
  progress: { completed: number; total: number } | null;
  publishedAt: string | null; scheduledFor: string | null; artwork: Artwork; continue: boolean;
};

function lessonRow(lesson: CurriculumLesson, art: ArtworkIndex, resumeId: string | null): LessonRow {
  // A lesson follows its nearest ancestor section's artwork unless it has its own.
  const inherited = [...lesson.path].reverse().map((section) => art.sections.get(section.id)).find(Boolean) ?? null;
  const base = { kind: "lesson" as const, id: lesson.id, title: lesson.title, continue: lesson.id === resumeId };
  if (lesson.upcoming) {
    return { ...base, state: "upcoming", lockReason: null, blocker: null, access: null, progress: null, publishedAt: null,
      scheduledFor: lesson.upcoming.scheduledFor, artwork: inherited };
  }
  const { state, lockReason } = lessonState(lesson);
  const blocker = lockReason === "lesson_order" && lesson.blocker
    ? ("lessonId" in lesson.blocker ? { lessonId: lesson.blocker.lessonId, title: lesson.blocker.title } : { lessonId: null, title: null }) : null;
  return {
    ...base, state, lockReason, blocker,
    access: { status: lesson.access.status, expiresAt: lesson.access.expiresAt },
    progress: lesson.progress ? { completed: lesson.progress.completed, total: lesson.progress.total } : null,
    publishedAt: lesson.publishedAt, scheduledFor: null, artwork: art.lessons.get(lesson.id) ?? inherited,
  };
}

export type UnitSummary = { kind: "unit"; id: string; title: string; artwork: Artwork; lessons: LessonCounts; continueLessonId: string | null };
export type LibraryEntry = UnitSummary | LessonRow;

function unitSummary(id: string, title: string, lessons: readonly CurriculumLesson[], art: ArtworkIndex, resumeId: string | null): UnitSummary {
  return { kind: "unit", id, title, artwork: art.sections.get(id) ?? null, lessons: counts(lessons),
    continueLessonId: lessons.some((lesson) => lesson.id === resumeId) ? resumeId : null };
}

/** Library entries in authored order: one per unit (top-level section) and one per lesson placed at a program root. */
export function buildLibrary(curriculum: MergedCurriculum, art: ArtworkIndex): LibraryEntry[] {
  const order: ({ unit: string; title: string } | { lesson: CurriculumLesson })[] = [];
  const members = new Map<string, CurriculumLesson[]>();
  for (const lesson of curriculum.lessons) {
    const top = lesson.path[0];
    if (!top) { order.push({ lesson }); continue; }
    if (!members.has(top.id)) { members.set(top.id, []); order.push({ unit: top.id, title: top.name }); }
    members.get(top.id)!.push(lesson);
  }
  return order.map((entry) => "lesson" in entry
    ? lessonRow(entry.lesson, art, curriculum.resumeId)
    : unitSummary(entry.unit, entry.title, members.get(entry.unit)!, art, curriculum.resumeId));
}

export type UnitSection = { kind: "section"; id: string; title: string; artwork: Artwork; lessons: LessonCounts; children: UnitNode[] };
export type UnitNode = UnitSection | LessonRow;
export type UnitPage = { unit: UnitSummary; expand: string[]; children: UnitNode[] };

/**
 * One unit's nested sections and lessons in tree order, or null when the unit has no lesson visible in this
 * scope. `expand` opens the sections leading to the Continue lesson and, in Show all, the spotlight lesson.
 */
export function buildUnit(curriculum: MergedCurriculum, art: ArtworkIndex, unitId: string): UnitPage | null {
  const lessons = curriculum.lessons.filter((lesson) => lesson.path[0]?.id === unitId);
  if (lessons.length === 0) return null;
  const root: UnitNode[] = [];
  const sections = new Map<string, { node: UnitSection; lessons: CurriculumLesson[] }>();
  for (const lesson of lessons) {
    let siblings = root;
    for (const { id, name } of lesson.path.slice(1)) {
      let section = sections.get(id);
      if (!section) {
        section = { node: { kind: "section", id, title: name, artwork: art.sections.get(id) ?? null, lessons: counts([]), children: [] }, lessons: [] };
        sections.set(id, section);
        siblings.push(section.node);
      }
      section.lessons.push(lesson);
      siblings = section.node.children;
    }
    siblings.push(lessonRow(lesson, art, curriculum.resumeId));
  }
  for (const section of sections.values()) section.node.lessons = counts(section.lessons);
  const resumePath = lessons.find((lesson) => lesson.id === curriculum.resumeId)?.path.map((section) => section.id) ?? [];
  const spotlight = curriculum.spotlightExpand[0] === unitId ? curriculum.spotlightExpand : [];
  const expand = [...new Set([...resumePath, ...spotlight])].filter((id) => id !== unitId);
  return { unit: unitSummary(unitId, lessons[0].path[0].name, lessons, art, curriculum.resumeId), expand, children: root };
}
