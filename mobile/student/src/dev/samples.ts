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
