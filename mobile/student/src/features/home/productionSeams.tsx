import type { StudentHomeService } from "../../api/studentHome.ts";
import { homeSummarySource } from "./content/feed.ts";
import type { LessonsService } from "../../api/studentLessons.ts";
import { LessonsTab } from "../lessons/LessonsTab.tsx";
import type { HomeSeams } from "./seams.ts";

/**
 * The Home seams production binds: the student ID shortcut (docs/id.md) and the Lessons tab
 * (docs/lessons.md). Each is bound only with its service; an unbound seam hides its control. The unit and
 * lesson pages (milestone 13) are not bound yet, so library rows don't open anything.
 */
export function productionHomeSeams({
  home,
  studentIds,
  lessons,
}: {
  /** Opens the student ID route; `null` when there is no ID service. */
  studentIds: ((academyId: string | null) => void) | null;
  lessons: LessonsService | null;
  home: StudentHomeService | null;
}): HomeSeams | undefined {
  if (!home && !studentIds && !lessons) return undefined;
  return {
    feed: home,
    summary: home ? homeSummarySource(home) : null,
    id: studentIds ? { open: studentIds } : null,
    tabs: lessons ? { lessons: (context) => <LessonsTab context={context} service={lessons} /> } : null,
  };
}
