import type { AcademyAccess } from "../../api/academies.ts";
import { JOIN_MESSAGES } from "../joining/messages.ts";

/** Copy for the selected academy landing. Status feedback only, no helper text. */
export const ACADEMY_MESSAGES = {
  loadFailed: "Couldn't load your academies.",
  notConnected: "This academy is no longer connected to your account.",
  studentRequired: JOIN_MESSAGES.studentRequired,
  phoneUnverified: "Verify your mobile number to open your academies.",
  network: JOIN_MESSAGES.network,
  rateLimited: JOIN_MESSAGES.rateLimited,
} as const;

/** The access state of the selected academy, or `null` when access is active. */
export function accessMessage(access: AcademyAccess): { tone: "info" | "warning"; title: string } | null {
  switch (access) {
    case "active":
      return null;
    case "not_started":
      return { tone: "info", title: "You're registered. Lessons open when teaching starts." };
    case "suspended":
      return { tone: "warning", title: "Your access to this academy is paused. Contact the academy." };
    case "no_current_year":
      return { tone: "info", title: "This academy has no open academic year right now." };
  }
}
