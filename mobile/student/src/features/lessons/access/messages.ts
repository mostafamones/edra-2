import type { AccessFailure } from "../../../api/lessonAccess.ts";
import { ACADEMY_MESSAGES } from "../../academy/messages.ts";

/** Copy for lesson access actions. Labels and status feedback only, no helper text. */
export const ACCESS_MESSAGES = {
  expired: "Lesson access expired",
  locked: "Lesson locked",
  revoked: "Lesson access removed",
  prerequisites: "Complete first",
  extend: "Extend by 48 hours",
  extensionTitle: "Use your 48-hour extension?",
  extensionUntil: "Access until",
  useExtension: "Use extension",
  redeem: "Redeem coupon",
  redeemTitle: "Redeem coupon",
  redeemAction: "Redeem",
  cancel: "Cancel",
  retry: "Try again",
  couponEmpty: "Enter your coupon code.",
  couponFormat: "Check the code and try again.",
  couponUnavailable: "This code can't be used.",
  couponMismatch: "This coupon isn't for this lesson.",
  couponUsed: "You've already used a coupon on this lesson.",
  prerequisitesRequired: "Complete the required work first.",
  extensionIneligible: "This lesson can't be extended.",
  unconfirmedCoupon: "Couldn't confirm your coupon",
  unconfirmedExtension: "Couldn't confirm your extension",
  changed: "This lesson changed. Check it and try again.",
  unavailable: "Lessons aren't available right now.",
  failed: "Couldn't complete this. Try again.",
  network: ACADEMY_MESSAGES.network,
  rateLimited: ACADEMY_MESSAGES.rateLimited,
  studentRequired: ACADEMY_MESSAGES.studentRequired,
  notConnected: ACADEMY_MESSAGES.notConnected,
} as const;

export function grantedMessage(until: string): string {
  return `Access until ${until}`;
}

/** "You've used your 48-hour extension at Newton Academy this year. Contact the academy for more time." */
export function extensionUsedMessage(academyName: string): string {
  return `You've used your 48-hour extension at ${academyName} this year. Contact the academy for more time.`;
}

export function revokedMessage(academyName: string): string {
  return `Contact ${academyName} for access.`;
}

/** "This is your only extension at Newton Academy for 2026–27. It starts now. Assignment deadlines stay the same." */
export function extensionTerms(academyName: string, yearLabel: string | null | undefined): string {
  const year = yearLabel ? `for ${yearLabel}` : "this year";
  return `This is your only extension at ${academyName} ${year}. It starts now. Assignment deadlines stay the same.`;
}

/** The required work, in the server's order: "Open Measuring g" or "Submit Worksheet 5 · Measuring g". */
export function prerequisiteLabel(item: Readonly<{ kind: "access" | "assignment" | "exam"; lessonTitle: string; title: string }>): {
  title: string;
  subtitle: string | null;
} {
  if (item.kind === "access") return { title: item.lessonTitle, subtitle: "Lesson" };
  return { title: item.title, subtitle: `${item.kind === "exam" ? "Exam" : "Assignment"} · ${item.lessonTitle}` };
}

/** Status for a definitive refusal or an unconfirmed outcome. `cancelled` shows nothing. */
export function accessFailureMessage(failure: AccessFailure, academyName: string): string | null {
  switch (failure.error) {
    case "cancelled":
      return null;
    case "coupon_unavailable":
      return failure.format ? ACCESS_MESSAGES.couponFormat : ACCESS_MESSAGES.couponUnavailable;
    case "coupon_type_mismatch":
      return ACCESS_MESSAGES.couponMismatch;
    case "coupon_used":
      return ACCESS_MESSAGES.couponUsed;
    case "prerequisites_required":
      return ACCESS_MESSAGES.prerequisitesRequired;
    case "extension_used":
      return extensionUsedMessage(academyName);
    case "extension_not_eligible":
      return ACCESS_MESSAGES.extensionIneligible;
    case "rate_limited":
      return ACCESS_MESSAGES.rateLimited;
    case "student_required":
      return ACCESS_MESSAGES.studentRequired;
    case "not_found":
      return ACCESS_MESSAGES.notConnected;
    case "learning_unavailable":
      return ACCESS_MESSAGES.unavailable;
    case "access_required":
    case "idempotency_conflict":
      return ACCESS_MESSAGES.changed;
    case "outcome_unknown":
      return ACCESS_MESSAGES.network;
    case "invalid":
    case "unauthenticated":
      return ACCESS_MESSAGES.failed;
  }
}
