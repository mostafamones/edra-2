import { STUDENT_SCHEME } from "../appIdentity.ts";

/**
 * Synthetic links for exercising intake in development. The tokens match the invitation token shape but
 * belong to no academy; resolving them against a real service fails as an invalid invitation.
 */
export const SAMPLE_STUDENT_TOKEN = "devStudentInvite_0000000000000000000000000A";
export const SAMPLE_BOOKING_TOKEN = "devBookingLink_00000000000000000000000000B0";

export const SAMPLE_LINKS = [
  { id: "student", label: "Student invite", url: `${STUDENT_SCHEME}://invite/student/${SAMPLE_STUDENT_TOKEN}` },
  { id: "booking", label: "Booking join link", url: `${STUDENT_SCHEME}:///invite/booking/${SAMPLE_BOOKING_TOKEN}/join` },
  { id: "invalid", label: "Malformed invite", url: `${STUDENT_SCHEME}://invite/student/short-token` },
  { id: "foreign", label: "Unrelated link", url: `${STUDENT_SCHEME}://expo-development-client/?url=http%3A%2F%2Fexample` },
] as const;

/**
 * Sign-in preview outcomes, chosen by the password typed into the preview (any valid Egyptian number). The
 * preview never contacts the auth service.
 */
export const PREVIEW_SIGN_IN_PASSWORDS = {
  success: "preview-success",
  network: "preview-offline",
  rateLimited: "preview-limited",
  other: "preview-error",
  unconfirmed: "preview-unverified",
} as const;

/**
 * Account creation and recovery preview outcomes (development only, never contacting a service). Chosen by
 * the last four digits of any valid Egyptian number, the code or the password typed into the preview.
 */
export const PREVIEW_REGISTRATION = {
  /** Phone suffixes for signup. Any other number gets a WhatsApp challenge that verifies once opened. */
  signupPhones: {
    "0000": "code fallback (inbound signup disabled)",
    "1111": "wait before a new link",
    "2222": "too many attempts",
    "3333": "no connection",
    "4444": "message from another number locks the link",
    "5555": "first link expires",
    "6666": "number already registered",
    "7777": "account refused for this number",
    "8888": "account creation fails once",
    "9999": "status checks fail twice",
  },
  /** Phone suffixes for recovery. Any other number receives a code. */
  recoveryPhones: { "1111": "code not delivered", "2222": "too many attempts", "3333": "no connection" },
  validCode: "246810",
  expiredCode: "000000",
  passwords: {
    weak: "preview-weak",
    unknown: "preview-unknown",
    recoveryExpired: "preview-expire",
    othersRemain: "preview-others",
  },
  /** Never a real number: the preview never opens the link. */
  whatsappNumber: "200000000000",
} as const;
