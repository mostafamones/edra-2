import type { InvitationPreviewError } from "../../api/invitationPreview.ts";
import type { ExitState, StaffHelpReason } from "../../api/invitations.ts";
import type { AcceptResult } from "../../links/intake.ts";
import { REGISTRATION_MESSAGES } from "../registration/validation.ts";

/** Copy for joining an academy, in the sign-in and setup tone. Status feedback only, no helper text. */
export const JOIN_MESSAGES = {
  invalid: "This invitation isn't valid. Ask the academy for a new one.",
  previewFailed: "Couldn't load this invitation.",
  resolveFailed: "Couldn't check this invitation.",
  confirmFailed: "Couldn't confirm. Try again.",
  entryChanged: "Your academy record changed. Check the details again.",
  choiceChanged: "The choices changed. Check them again.",
  notMe: "Contact the academy to correct your record before connecting.",
  studentRequired: "Edra Student is for student accounts.",
  phoneUnverified: "Verify your mobile number before joining an academy.",
  setupRequired: "Finish your account setup to join this academy.",
  notEdraLink: "Use an Edra invitation link.",
  invalidLink: "This invitation link isn't valid.",
  storageFailed: "Couldn't keep this invitation. Try again.",
  linkRequired: "Paste an invitation link.",
  network: REGISTRATION_MESSAGES.network,
  rateLimited: REGISTRATION_MESSAGES.rateLimited,
  unavailable: REGISTRATION_MESSAGES.unavailable,
} as const;

/** Enrollment states with no choice to offer (normally the server answers `level_unavailable` instead). */
export const ENROLL_MESSAGES = {
  noProgram: "This academy doesn't offer your level this year. Contact the academy.",
  noGroup: "No group has room right now. Contact the academy.",
} as const;

/** `2026` as "Academic year 2026–27". */
export function academicYear(startYear: number): string {
  return `Academic year ${startYear}–${String((startYear + 1) % 100).padStart(2, "0")}`;
}

export function previewErrorMessage(error: InvitationPreviewError): string {
  switch (error) {
    case "invalid":
      return JOIN_MESSAGES.invalid;
    case "rate_limited":
      return JOIN_MESSAGES.rateLimited;
    case "network":
      return JOIN_MESSAGES.network;
    default:
      return JOIN_MESSAGES.previewFailed;
  }
}

export function acceptMessage(result: Exclude<AcceptResult, "accepted">): string {
  switch (result) {
    case "invalid":
      return JOIN_MESSAGES.invalidLink;
    case "storageFailed":
      return JOIN_MESSAGES.storageFailed;
    case "unsupported":
      return JOIN_MESSAGES.notEdraLink;
  }
}

function staffHelp(reason: StaffHelpReason | null): string {
  switch (reason) {
    case "archived":
      return "Your record at this academy is archived. Contact the academy to restore it.";
    case "conflict":
      return "More than one record at this academy matches your account. Contact the academy to resolve it.";
    default:
      return "Your details don't match the academy's record. Contact the academy to connect your account.";
  }
}

export function exitMessage(state: ExitState): string {
  switch (state.result) {
    case "staff_help":
      return staffHelp(state.reason);
    case "level_unavailable":
      return "This academy doesn't offer your level this year. Contact the academy.";
    case "closed":
      return "This academy isn't accepting students right now. Contact the academy.";
    case "unavailable":
      return "This invitation can't be used right now. Contact the academy.";
    case "form":
      return "Book your place with the academy's booking form first.";
    case "invalid":
      return JOIN_MESSAGES.invalid;
  }
}
