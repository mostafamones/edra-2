import type { ComponentType } from "react";

import type { CurriculumArtwork, LessonScope } from "../../api/studentLessons.ts";
import type { HomeContext } from "../home/seams.ts";

/**
 * Typed navigation seams from the Lessons library to the unit and lesson pages (bound in production through
 * `LessonsTab`'s `pages`, see `LESSON_PAGES`). Targets carry identifiers and the title
 * for the native header only, never tokens or protected lesson data; the destination re-reads its own
 * authority-checked data when it opens. Each always names the owning academy, never All academies.
 */

/** A unit page. `show` keeps the library's scope (My lessons or Show all), as the contract requires. */
export type UnitTarget = Readonly<{
  academyId: string;
  unitId: string;
  show: LessonScope;
  title: string;
  /** Optional nested section to expand and scroll directly into view (e.g. from Global Search). */
  focusSectionId?: string | null;
  /** Optional back button label override (defaults to "Lessons"). */
  backLabel?: string;
}>;

/** A lesson's page. Lesson detail has no scope parameter. */
export type LessonTarget = Readonly<{ academyId: string; lessonId: string; title: string; artwork?: CurriculumArtwork }>;

/** The Lessons tab's own native stack. `Unit` and `Lesson` are registered only when bound. */
export type LessonsStackParamList = {
  Library: undefined;
  Unit: UnitTarget;
  Lesson: LessonTarget;
};

export type LessonsDestinationProps<T> = Readonly<{
  target: T;
  /** The shared academy context (account scope, selection, refresh count). */
  context: HomeContext;
  /** Pushes a lesson above this page in the Lessons stack; absent while the lesson destination is unbound. */
  openLesson?: (target: LessonTarget) => void;
  /** Returns to the previous page (a 404, a lost academy or a lesson that is no longer visible). */
  close: () => void;
}>;

/**
 * The unit and lesson page components. Production binds `LESSON_PAGES` (`UnitScreen.tsx`, `LessonScreen.tsx`).
 * While a destination is unbound the library shows its rows without a chevron or press action, so nothing
 * leads to a dead route.
 */
export type LessonsDestinations = Readonly<{
  unit?: ComponentType<LessonsDestinationProps<UnitTarget>> | null;
  lesson?: ComponentType<LessonsDestinationProps<LessonTarget>> | null;
}>;
