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
