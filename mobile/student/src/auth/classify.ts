import type { AuthFailureKind, SignInFailureKind } from "./authority.ts";

/**
 * supabase-js error classification by error type and auth-server status/code, never by message text.
 * Reads the same `__isAuthError`/`name` fields as the SDK's own guards so this file stays dependency-free.
 * Mirrors the instructor companion (`mobile/react-native/src/features/access/classify.ts`).
 */
const REJECTED_CODES = new Set([
  "session_not_found", "session_expired", "refresh_token_not_found", "refresh_token_already_used",
  "user_not_found", "user_banned", "bad_jwt", "invalid_jwt", "no_authorization",
]);

type Fields = { __isAuthError?: unknown; name?: unknown; status?: unknown; code?: unknown };
const fields = (error: unknown): Fields => (typeof error === "object" && error !== null ? (error as Fields) : {});

export function classifySessionError(error: unknown): AuthFailureKind {
  const e = fields(error);
  if (e.name === "AbortError") return "cancelled";
  const name = e.__isAuthError === true && typeof e.name === "string" ? e.name : null;
  switch (name) {
    case "AuthSessionMissingError":
      return "signedOut";
    case "AuthRefreshDiscardedError":
      return "cancelled";
    case "AuthApiError": {
      const { status, code } = e;
      if (typeof status !== "number" || status === 429 || status >= 500) return "unavailable";
      return status >= 400 && status < 500 && typeof code === "string" && REJECTED_CODES.has(code)
        ? "signedOut"
        : "unavailable";
    }
    default:
      return "unavailable"; // AuthRetryableFetchError (network, 502–504) and unknown errors
  }
}

const RATE_LIMIT_CODES = new Set(["over_request_rate_limit", "over_sms_send_rate_limit"]);

/** Password sign-in failures, by error type and auth-server status/code. */
export function classifySignInError(error: unknown): SignInFailureKind {
  const e = fields(error);
  const name = e.__isAuthError === true && typeof e.name === "string" ? e.name : null;
  if (name === "AuthRetryableFetchError") return "network";
  if (name !== "AuthApiError") return "other";
  const { status, code } = e;
  if (status === 429 || (typeof code === "string" && RATE_LIMIT_CODES.has(code))) return "rateLimited";
  if (code === "phone_not_confirmed") return "phoneNotConfirmed";
  return code === "invalid_credentials" ? "invalidCredentials" : "other";
}
