import { westernDigits } from "../../auth/phone.ts";
import {
  CODE_LENGTH,
  NAME_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  type CodeError,
  type RecoveryCompleteError,
  type SignupCompleteError,
  type SignupStartError,
  type SignupStatus,
} from "../../auth/registration.ts";
import { SIGN_IN_MESSAGES } from "../auth/signInForm.ts";

/** Copy for account creation and recovery, in the sign-in tone. Mirrors the web's signup outcomes. */
export const REGISTRATION_MESSAGES = {
  phoneRequired: SIGN_IN_MESSAGES.phoneRequired,
  phoneInvalid: SIGN_IN_MESSAGES.phoneInvalid,
  firstNameRequired: "Enter your first name.",
  lastNameRequired: "Enter your last name.",
  nameTooLong: `Use ${NAME_MAX_LENGTH} characters or fewer.`,
  passwordRequired: "Enter a password.",
  passwordShort: `Use at least ${PASSWORD_MIN_LENGTH} characters.`,
  passwordLong: `Use ${PASSWORD_MAX_LENGTH} characters or fewer.`,
  confirmRequired: "Confirm your new password.",
  confirmMismatch: "Passwords don't match.",
  codeRequired: `Enter the ${CODE_LENGTH}-digit code.`,
  network: SIGN_IN_MESSAGES.network,
  unavailable: "Edra can't do this right now. Try again.",
  cooldown: "Wait a moment before trying again.",
  rateLimited: "Too many attempts. Try again later.",
  linkExpired: "This link has expired. Create a new one.",
  locked: "Too many messages came from a different number. Create a new link.",
  superseded: "A newer verification replaced this one. Start again.",
  completed: "This account is already set up. Sign in instead.",
  alreadyRegistered: "An account already uses this number. Sign in instead.",
  conflict: "Edra can't create an account for this number. Contact your academy.",
  notFound: "Start again to create a new link.",
  weakPassword: "Choose a stronger password.",
  weakRecoveryPassword: "Choose a different, stronger password.",
  recoveryUnknown: "Couldn't confirm the update. Try again.",
  passwordMaybeChanged: "Your password may have changed. Sign in with your new password, or reset it again.",
  invalidCode: "That code is incorrect.",
  possiblyUsedCode: "That code may already have been used. Request a new one.",
  expiredCode: "That code has expired. Request a new one.",
  deliveryFailed: "Edra couldn't send the code. Try again.",
  recoveryExpired: "Recovery expired. Request a new code.",
  codeResent: "A new code was sent.",
  checkingOffline: "Can't reach Edra. Still waiting for your message.",
  accountCreated: "Account created. Sign in to continue.",
  codeUnconfirmed: "Couldn't confirm the code. Try again.",
  originalPassword: "If you already have an account, sign in with your original password or reset it.",
  passwordUpdated: "Password updated. Sign in with your new password.",
  passwordUpdatedOthersRemain: "Password updated. Other devices may stay signed in until they're signed out.",
} as const;

export type FieldError = string | null;

/** Web `signUpSchema` name rules: trimmed, 1–50 characters. */
export function nameError(value: string, which: "first" | "last"): FieldError {
  const trimmed = value.trim();
  if (!trimmed) return which === "first" ? REGISTRATION_MESSAGES.firstNameRequired : REGISTRATION_MESSAGES.lastNameRequired;
  return trimmed.length > NAME_MAX_LENGTH ? REGISTRATION_MESSAGES.nameTooLong : null;
}

/** The new-password policy shared by creation and recovery. Never trims: spaces are part of a password. */
export function newPasswordError(value: string): FieldError {
  if (!value) return REGISTRATION_MESSAGES.passwordRequired;
  if (value.length < PASSWORD_MIN_LENGTH) return REGISTRATION_MESSAGES.passwordShort;
  return value.length > PASSWORD_MAX_LENGTH ? REGISTRATION_MESSAGES.passwordLong : null;
}

/** Digits only (Arabic-Indic and Persian digits converted), at most six. For typing and pasting codes. */
export function codeInput(value: string): string {
  return westernDigits(value).replace(/\D/g, "").slice(0, CODE_LENGTH);
}

export function codeError(value: string): FieldError {
  return new RegExp(`^\\d{${CODE_LENGTH}}$`).test(value) ? null : REGISTRATION_MESSAGES.codeRequired;
}

/** Web full-name composition: `${first} ${last}`, each trimmed. */
export function fullName(first: string, last: string): string {
  return `${first.trim()} ${last.trim()}`;
}

export function signupStartMessage(error: Exclude<SignupStartError, "use_code">): string {
  switch (error) {
    case "cooldown":
      return REGISTRATION_MESSAGES.cooldown;
    case "rate_limited":
      return REGISTRATION_MESSAGES.rateLimited;
    case "network":
      return REGISTRATION_MESSAGES.network;
    case "invalid_request":
    case "unavailable":
      return REGISTRATION_MESSAGES.unavailable;
  }
}

/** Copy for a terminal challenge status or completion refusal. */
export function signupOutcomeMessage(error: Exclude<SignupStatus, "pending" | "verified"> | SignupCompleteError): string {
  switch (error) {
    case "expired":
      return REGISTRATION_MESSAGES.linkExpired;
    case "locked":
      return REGISTRATION_MESSAGES.locked;
    case "superseded":
      return REGISTRATION_MESSAGES.superseded;
    case "completed":
      return REGISTRATION_MESSAGES.completed;
    case "already_registered":
      return REGISTRATION_MESSAGES.alreadyRegistered;
    case "conflict":
      return REGISTRATION_MESSAGES.conflict;
    case "not_found":
    case "invalid_request":
      return REGISTRATION_MESSAGES.notFound;
    case "weak_password":
      return REGISTRATION_MESSAGES.weakPassword;
    case "network":
      return REGISTRATION_MESSAGES.network;
    case "pending":
    case "unavailable":
      return REGISTRATION_MESSAGES.unavailable;
  }
}

export function codeMessage(error: CodeError): string {
  switch (error) {
    case "invalid_code":
      return REGISTRATION_MESSAGES.invalidCode;
    case "expired_code":
      return REGISTRATION_MESSAGES.expiredCode;
    case "rate_limited":
      return REGISTRATION_MESSAGES.rateLimited;
    case "delivery_failed":
      return REGISTRATION_MESSAGES.deliveryFailed;
    case "already_registered":
      return REGISTRATION_MESSAGES.alreadyRegistered;
    case "weak_password":
      return REGISTRATION_MESSAGES.weakPassword;
    case "network":
      return REGISTRATION_MESSAGES.network;
    case "unavailable":
      return REGISTRATION_MESSAGES.unavailable;
  }
}

export function recoveryCompleteMessage(error: RecoveryCompleteError): string {
  switch (error) {
    case "session_expired":
      return REGISTRATION_MESSAGES.recoveryExpired;
    case "weak_password":
      return REGISTRATION_MESSAGES.weakRecoveryPassword;
    case "outcome_unknown":
      return REGISTRATION_MESSAGES.recoveryUnknown;
    case "password_maybe_changed":
      return REGISTRATION_MESSAGES.passwordMaybeChanged;
    case "rate_limited":
      return REGISTRATION_MESSAGES.rateLimited;
    case "network":
      return REGISTRATION_MESSAGES.network;
    case "unavailable":
      return REGISTRATION_MESSAGES.unavailable;
  }
}
