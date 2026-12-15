const AUTH_ERROR_MESSAGES: Array<[RegExp, string]> = [
  [/invalid login credentials/i, "The phone number or password is incorrect."],
  [/phone.*already.*registered|user already registered/i, "An account already uses this phone number."],
  // Supabase reports wrong and expired codes with the same message.
  [/token has expired or is invalid/i, "That code is incorrect or has expired. Check it or request a new code."],
  [/otp.*expired|token has expired/i, "That code has expired. Request a new code."],
  [/invalid.*otp|token.*invalid/i, "The verification code is incorrect."],
  [/rate limit|over.*limit|too many requests/i, "Too many attempts. Please wait before trying again."],
  [/whatsapp.*timed out|timed out.*whatsapp/i, "WhatsApp delivery timed out. Request a new code."],
  [/whatsapp.*rejected|send sms hook|unable to send.*(?:sms|message)|sms.*provider/i, "We could not send the WhatsApp code. Please try again."],
  [/phone.*provider.*disabled|phone.*signups.*disabled/i, "Phone authentication is not enabled yet."],
  [/password.*weak|weak password/i, "Choose a stronger password."],
  [/different from the old password/i, "Choose a password different from your current one."],
  [/signup.*disabled/i, "Account creation is temporarily unavailable."],
];

export function getAuthErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const knownMessage = AUTH_ERROR_MESSAGES.find(([pattern]) => pattern.test(message))?.[1];
  if (process.env.NODE_ENV === "development" && message) {
    return `${knownMessage ?? "Authentication failed."} (${message.slice(0, 240)})`;
  }

  return knownMessage ?? "We could not complete that request. Please try again.";
}

const SIGNUP_ERROR_MESSAGES: Record<string, string> = {
  invalid_request: "Check your details and try again.",
  cooldown: "Wait a moment before trying again.",
  rate_limited: "Too many attempts. Try again in an hour.",
  expired: "This link has expired. Create a new one.",
  locked: "Too many messages came from a different number. Create a new link.",
  superseded: "A newer verification replaced this one. Start again.",
  completed: "This signup is already complete. Sign in instead.",
  already_registered: "An account already uses this phone number. Sign in instead.",
  conflict: "We could not create an account for this number. Contact your academy.",
  weak_password: "Choose a stronger password.",
  not_found: "Start again to create a new link.",
  pending: "We have not received your WhatsApp message yet.",
};

/** Messages for the inbound WhatsApp signup outcomes. */
export function getSignupErrorMessage(code: string) {
  return SIGNUP_ERROR_MESSAGES[code] ?? "Account creation is unavailable right now. Please try again.";
}
