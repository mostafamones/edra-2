import { JOIN_MESSAGES } from "../../joining/messages.ts";

/** Copy for Home's content sections. Labels and status feedback only, no helper text. */
export const HOME_CONTENT_MESSAGES = {
  loadFailed: "Couldn't load Home.",
  refreshFailed: "Couldn't refresh",
  network: JOIN_MESSAGES.network,
  rateLimited: JOIN_MESSAGES.rateLimited,
  today: "Today",
  records: "My records",
  continueLearning: "Continue learning",
  continueAction: "Continue",
  upNext: "Up next",
  nothingToday: "Nothing scheduled today",
  noneYet: "None yet",
  results: "Results",
  latestScore: "Latest score",
  attendance: "Attendance",
  learningUnavailable: "Couldn't load Continue learning.",
  todayUnavailable: "Couldn't load Today.",
  resultsUnavailable: "Couldn't load Results.",
  attendanceUnavailable: "Couldn't load Attendance.",
  tryAgain: "Try again",
} as const;
