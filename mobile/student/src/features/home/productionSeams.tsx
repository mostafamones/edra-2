import type { StudentLessonsService } from "../../api/studentLessons.ts";
import type { LessonActions } from "../lessons/actions.ts";
import type { StudentHomeService } from "../../api/studentHome.ts";
import { homeSummarySource } from "./content/feed.ts";
import { LESSON_PAGES, LessonsTab } from "../lessons/LessonsTab.tsx";
import type { HomeSeams } from "./seams.ts";

/**
 * The Home seams production binds: the student ID shortcut (docs/id.md) and the Lessons tab with its unit and
 * lesson pages (docs/lessons.md, docs/unit-and-lesson.md). Each is bound only with its service; an unbound
 * seam hides its control. `lessonActions` supplies playback and access services for both tabs.
 */
export function productionHomeSeams({
  home,
  work,
  studentIds,
  lessons,
  lessonActions = null,
}: {
  /** Opens the student ID route; `null` when there is no ID service. */
  studentIds: ((academyId: string | null) => void) | null;
  lessons: StudentLessonsService | null;
  lessonActions?: LessonActions | null;
  work?: import("../../api/work.ts").WorkService | null;
  home: StudentHomeService | null;
}): HomeSeams | undefined {
  if (!home && !studentIds && !lessons) return undefined;
  return {
    work,
    feed: home,
    summary: home ? homeSummarySource(home) : null,
    id: studentIds ? { open: studentIds } : null,
    lesson: lessons ? LESSON_PAGES.lesson : null,
    lessonPages: lessons ? { service: lessons, actions: lessonActions } : undefined,
    tabs: lessons ? { lessons: (context) => <LessonsTab context={context} service={lessons} pages={{ service: lessons, actions: lessonActions }} /> } : null,
  };
}
