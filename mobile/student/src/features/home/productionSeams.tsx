import type { StudentLessonsService } from "../../api/studentLessons.ts";
import type { LessonActions } from "../lessons/actions.ts";
import { LessonsTab } from "../lessons/LessonsTab.tsx";
import type { HomeSeams } from "./seams.ts";

/**
 * The Home seams production binds: the student ID shortcut (docs/id.md) and the Lessons tab with its unit and
 * lesson pages (docs/lessons.md, docs/unit-and-lesson.md). Each is bound only with its service; an unbound
 * seam hides its control. `lessonActions` binds the later player, document, assessment, coupon and extension
 * flows; none exists yet, so production passes none and the lesson page shows no control for them.
 */
export function productionHomeSeams({
  studentIds,
  lessons,
  lessonActions = null,
}: {
  /** Opens the student ID route; `null` when there is no ID service. */
  studentIds: ((academyId: string | null) => void) | null;
  lessons: StudentLessonsService | null;
  lessonActions?: LessonActions | null;
}): HomeSeams | undefined {
  if (!studentIds && !lessons) return undefined;
  return {
    id: studentIds ? { open: studentIds } : null,
    tabs: lessons ? { lessons: (context) => <LessonsTab context={context} service={lessons} pages={{ service: lessons, actions: lessonActions }} /> } : null,
  };
}
