import type { SetupFailure } from "../../api/studentSetup.ts";
import { REGISTRATION_MESSAGES } from "../registration/validation.ts";

/** Copy for student setup, in the sign-in and registration tone. */
export const SETUP_MESSAGES = {
  phoneRequired: "Enter your parent's mobile number.",
  phoneInvalid: REGISTRATION_MESSAGES.phoneInvalid,
  samePhone: "Use a different number from your own.",
  codeRequired: REGISTRATION_MESSAGES.codeRequired,
  incorrectCode: REGISTRATION_MESSAGES.invalidCode,
  codeEnded: "This code can no longer be used. Send a new code.",
  codeResent: REGISTRATION_MESSAGES.codeResent,
  linkExpired: "This link has expired. Create a new one.",
  linkLocked: "A message came from a different number. Create a new link.",
  linkSuperseded: "A newer link replaced this one. Create a new one.",
  checkingOffline: "Can't reach Edra. Still waiting for your parent's message.",
  levelRequired: "Choose your level.",
  loadFailed: "Couldn't load your account setup.",
  cancelFailed: "Couldn't cancel this verification. Try again.",
  shareFailed: "Couldn't open sharing.",
  studentRequired: "Edra Student is for student accounts.",
  phoneUnverified: "Verify your own mobile number before adding a parent.",
  unsupportedRecipient: "This number can't receive WhatsApp messages. Use another number.",
  deliveryFailed: REGISTRATION_MESSAGES.deliveryFailed,
  cooldown: REGISTRATION_MESSAGES.cooldown,
  rateLimited: REGISTRATION_MESSAGES.rateLimited,
  network: REGISTRATION_MESSAGES.network,
  unavailable: REGISTRATION_MESSAGES.unavailable,
} as const;

/** A failure as a form-level message. Field-level failures are mapped by the flow. */
export function setupFailureMessage(error: SetupFailure): string {
  switch (error) {
    case "same_phone":
      return SETUP_MESSAGES.samePhone;
    case "invalid_phone":
      return SETUP_MESSAGES.phoneInvalid;
    case "cooldown":
      return SETUP_MESSAGES.cooldown;
    case "rate_limited":
      return SETUP_MESSAGES.rateLimited;
    case "incorrect_code":
      return SETUP_MESSAGES.incorrectCode;
    case "code_ended":
      return SETUP_MESSAGES.codeEnded;
    case "delivery_failed":
      return SETUP_MESSAGES.deliveryFailed;
    case "unsupported_recipient":
      return SETUP_MESSAGES.unsupportedRecipient;
    case "phone_unverified":
      return SETUP_MESSAGES.phoneUnverified;
    case "student_required":
      return SETUP_MESSAGES.studentRequired;
    case "network":
      return SETUP_MESSAGES.network;
    default:
      return SETUP_MESSAGES.unavailable;
  }
}
