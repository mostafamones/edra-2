import type { LessonsFailure } from "../../api/studentLessons.ts";
import { ACADEMY_MESSAGES } from "../academy/messages.ts";

/** Copy for the Lessons library. Labels and status feedback only, no helper text. */
export const LESSONS_MESSAGES = {
  title: "Lessons",
  showAll: "Show all",
  loading: "Loading lessons",
  loadFailed: "Couldn't load your lessons.",
  academyFailed: "Couldn't load this academy's lessons.",
  unavailable: "Lessons aren't available right now.",
  emptyMine: "No lessons yet",
  emptyAll: "No lessons published yet",
  truncated: "Showing the first 2,000 lessons.",
  retry: "Try again",
  network: ACADEMY_MESSAGES.network,
  rateLimited: ACADEMY_MESSAGES.rateLimited,
  studentRequired: ACADEMY_MESSAGES.studentRequired,
  notConnected: ACADEMY_MESSAGES.notConnected,
} as const;

export function lessonsMessageOf(error: LessonsFailure): string {
  switch (error) {
    case "network":
      return LESSONS_MESSAGES.network;
    case "rate_limited":
      return LESSONS_MESSAGES.rateLimited;
    case "student_required":
      return LESSONS_MESSAGES.studentRequired;
    case "not_connected":
      return LESSONS_MESSAGES.notConnected;
    default:
      return LESSONS_MESSAGES.loadFailed;
  }
}

/** Copy for the unit and lesson pages. Labels and status feedback only, no helper text. */
export const PAGE_MESSAGES = {
  loadingUnit: "Loading unit",
  loadingLesson: "Loading lesson",
  unitFailed: "Couldn't load this unit.",
  lessonFailed: "Couldn't load this lesson.",
  unitMissing: "This unit isn't available.",
  lessonMissing: "This lesson isn't available.",
  back: "Back",
  retry: LESSONS_MESSAGES.retry,
  truncated: "Some lessons in this unit may not be shown.",
  expand: "Expand",
  collapse: "Collapse",
  continue: "Continue",
  // Lesson page
  activities: (completed: number, total: number) => `${completed} of ${total} ${total === 1 ? "activity" : "activities"} complete`,
  watched: "Watched",
  inProgress: "In progress",
  notStarted: "Not started",
  locked: "Locked",
  accessUntil: (when: string) => `Access until ${when}`,
  watchFirst: (title: string) => `Watch ${title} first`,
  watchEarlier: "Watch an earlier lesson first",
  openBlocker: (title: string) => `Open ${title}`,
  expired: "Lesson access expired",
  revoked: "Access revoked",
  contact: (academy: string) => `Contact ${academy}`,
  prerequisites: "Before this lesson",
  unlocked: "Unlocked",
  notUnlocked: "Not unlocked",
  submitted: "Submitted",
  notSubmitted: "Not submitted",
  material: "Activities",
  noMaterial: "No activities in this lesson yet",
  unavailableItem: "Locked",
  video: "Video",
  document: "Document",
  assignment: "Assignment",
  exam: "Exam",
  answers: "Answers",
  paused: "Paused",
  start: "Start",
  resume: "Resume",
  watchAgain: "Watch again",
  redeemCoupon: "Redeem coupon",
  extend: "Extend by 48 hours",
  nextLesson: "Next lesson",
} as const;
