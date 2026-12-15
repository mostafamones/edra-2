import type { AcademyAccess } from "../../api/academies.ts";
import { JOIN_MESSAGES } from "../joining/messages.ts";

/** Copy for Home's academy context. Status feedback only, no helper text. */
export const ACADEMY_MESSAGES = {
  loadFailed: "Couldn't load your academies.",
  notConnected: "This academy is no longer connected to your account.",
  studentRequired: JOIN_MESSAGES.studentRequired,
  phoneUnverified: "Verify your mobile number to open your academies.",
  network: JOIN_MESSAGES.network,
  rateLimited: JOIN_MESSAGES.rateLimited,
} as const;

/** The selected academy's access state on Home, or `null` when access is active. Status only, never staff reasons. */
export function accessStatus(access: AcademyAccess, academyName: string): { tone: "info" | "danger"; title: string; message?: string } | null {
  switch (access) {
    case "active":
      return null;
    case "not_started":
      return { tone: "info", title: "Classes haven’t started yet" };
    case "suspended":
      return { tone: "danger", title: "Online access suspended", message: `Contact ${academyName} to restore access.` };
    case "no_current_year":
      return { tone: "info", title: "No open academic year" };
  }
}

/** "2026–27". */
export function yearSpan(startYear: number): string {
  return `${startYear}–${String((startYear + 1) % 100).padStart(2, "0")}`;
}
