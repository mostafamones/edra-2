import type { ComponentType } from "react";

import type { LessonScope } from "../../api/studentLessons.ts";
import type { HomeContext } from "../home/seams.ts";

/**
 * Typed navigation seams from the Lessons library to milestone 13. Targets carry identifiers and the title
 * for the native header only, never tokens or protected lesson data; the destination re-reads its own
 * authority-checked data when it opens. Each always names the owning academy, never All academies.
 */

/** A unit page. `show` keeps the library's scope (My lessons or Show all), as the contract requires. */
export type UnitTarget = Readonly<{ academyId: string; unitId: string; show: LessonScope; title: string }>;

/** A lesson's page. Lesson detail has no scope parameter. */
export type LessonTarget = Readonly<{ academyId: string; lessonId: string; title: string }>;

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
 * Milestone 13 binds these. While a destination is unbound the library shows its rows without a chevron
 * or press action, so nothing in production leads to a dead route.
 */
export type LessonsDestinations = Readonly<{
  unit?: ComponentType<LessonsDestinationProps<UnitTarget>> | null;
  lesson?: ComponentType<LessonsDestinationProps<LessonTarget>> | null;
}>;
