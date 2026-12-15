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

/**
 * Student setup preview (development only, never contacting a service). The starting state is chosen from
 * the setup preview list; outcomes follow the last four digits of the parent number or the code typed.
 */
export const PREVIEW_SETUP = {
  /** Starting states listed by the setup preview. */
  scenarios: {
    fresh: "New student: WhatsApp link or code",
    codeOnly: "Code only (links turned off)",
    interruptedLink: "Interrupted WhatsApp link",
    interruptedCode: "Interrupted parent code",
    level: "Parent verified: choose a level",
    levelRetry: "Level answer lost once",
    loadFails: "Setup status fails once",
    staff: "Staff account",
    done: "Setup already complete",
  },
  /** Parent number suffixes. Any other number verifies once its link is shared (or with the valid code). */
  parentPhones: {
    "1111": "wait before a new challenge",
    "2222": "too many challenges",
    "3333": "no connection",
    "4444": "message from another number locks the link",
    "5555": "the link expires",
    "6666": "the code isn't delivered",
    "7777": "the number can't receive WhatsApp",
    "9999": "status checks fail twice",
  },
  /** The preview account's own number: using it as the parent number is refused. */
  accountPhone: "+201009990000",
  validCode: "246810",
  endedCode: "000000",
  /** Never a real number: the preview never opens or sends the link. */
  whatsappNumber: "200000000001",
} as const;

export type PreviewSetupScenario = keyof typeof PREVIEW_SETUP.scenarios;
