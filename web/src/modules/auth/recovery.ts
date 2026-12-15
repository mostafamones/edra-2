import "@tanstack/react-start/server-only";

import { publicEnv } from "@/lib/env/public";

import {
  createClient as createStatelessClient,
  isAuthError,
  isAuthRetryableFetchError,
  isAuthSessionMissingError,
  isAuthWeakPasswordError,
  type SupabaseClient,
} from "@supabase/supabase-js";

import type { VerificationInput } from "./validation";

export type RecoveryTokens = { accessToken: string; refreshToken: string };

/**
 * Typed outcome of a Supabase Auth error, from its `code`, `status` and class rather than its message.
 * `unavailable` means the request may not have reached Auth or Auth failed (network, timeout, 5xx);
 * `rejected` is any other definite refusal.
 */
export type AuthFailure = "invalid_code" | "weak_password" | "same_password" | "throttled" | "session" | "unavailable" | "rejected";

const THROTTLE_CODES = new Set(["over_request_rate_limit", "over_sms_send_rate_limit", "over_email_send_rate_limit"]);
const UNAVAILABLE_CODES = new Set(["unexpected_failure", "request_timeout", "hook_timeout", "hook_timeout_after_retry"]);
const CODE_CODES = new Set(["otp_expired", "invalid_credentials", "otp_disabled", "phone_not_confirmed", "user_not_found"]);
const SESSION_CODES = new Set([
  "session_not_found", "session_expired", "refresh_token_not_found", "refresh_token_already_used", "bad_jwt", "no_authorization", "user_banned",
]);

export function classifyAuthError(error: unknown): AuthFailure {
  if (isAuthWeakPasswordError(error)) return "weak_password";
  if (!isAuthError(error)) return "unavailable";
  const code = error.code ?? "";
  const status = error.status ?? 0;
  if (code === "weak_password") return "weak_password";
  if (code === "same_password") return "same_password";
  if (THROTTLE_CODES.has(code) || status === 429) return "throttled";
  if (isAuthRetryableFetchError(error) || UNAVAILABLE_CODES.has(code) || status === 0 || status >= 500) return "unavailable";
  if (CODE_CODES.has(code)) return "invalid_code";
  if (isAuthSessionMissingError(error) || SESSION_CODES.has(code) || status === 401 || status === 403) return "session";
  return "rejected";
}

export type VerifyRecoveryResult =
  | { ok: true; tokens: RecoveryTokens; userId: string }
  | { ok: false; message: string; failure: AuthFailure };

export type RecoveryResult =
  | { ok: true }
  | { ok: false; stage: "session" | "update"; message: string; failure: AuthFailure; passwordUpdated: false }
  | { ok: false; stage: "signout"; message: string; passwordUpdated: true };

/** Recovery cookie: httpOnly, scoped to the recovery route, and short-lived. */
export const RECOVERY_COOKIE = "edra_recovery_session";
export const RECOVERY_COOKIE_PATH = "/auth/recover";
export const RECOVERY_WINDOW_SECONDS = 10 * 60;

const SIGN_OUT_ATTEMPTS = 3;

export function createRecoveryClient() {
  return createStatelessClient(
    publicEnv.supabaseUrl,
    publicEnv.supabasePublishableKey,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
}

export function encodeRecoveryTokens(tokens: RecoveryTokens) {
  return Buffer.from(JSON.stringify(tokens)).toString("base64url");
}

export function decodeRecoveryTokens(value: string | undefined): RecoveryTokens | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString()) as Partial<RecoveryTokens>;
    return typeof parsed.accessToken === "string" && typeof parsed.refreshToken === "string"
      ? { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken }
      : null;
  } catch {
    return null;
  }
}

/**
 * Password recovery runs entirely on the server. The recovery OTP is verified on its own step so a
 * wrong code is reported immediately, and the resulting session is held only in an httpOnly cookie
 * scoped to the recovery route; it never reaches browser JavaScript. The database also refuses
 * every phone-code session for application operations (edra_auth.check_request), so the session
 * grants nothing beyond setting a password.
 */
export async function verifyRecoveryCode(
  input: VerificationInput,
  client: SupabaseClient = createRecoveryClient(),
): Promise<VerifyRecoveryResult> {
  const verified = await client.auth.verifyOtp({ phone: input.phone, token: input.code, type: "sms" });
  const session = verified.data.session;
  if (verified.error || !session) {
    return { ok: false, message: verified.error?.message ?? "Verification failed", failure: verified.error ? classifyAuthError(verified.error) : "invalid_code" };
  }
  return { ok: true, tokens: { accessToken: session.access_token, refreshToken: session.refresh_token }, userId: session.user.id };
}

/**
 * Sets the new password with the verified recovery session, then revokes every session globally,
 * which also invalidates other sessions' unexpired access tokens. A rejected password leaves the
 * recovery session in place so the user can choose another without requesting a new code.
 */
export async function completePasswordRecovery(
  password: string,
  tokens: RecoveryTokens,
  client: SupabaseClient = createRecoveryClient(),
): Promise<RecoveryResult> {
  const restored = await client.auth.setSession({ access_token: tokens.accessToken, refresh_token: tokens.refreshToken });
  if (restored.error || !restored.data.session) {
    return {
      ok: false, stage: "session", message: restored.error?.message ?? "Recovery session expired",
      failure: restored.error ? classifyAuthError(restored.error) : "session", passwordUpdated: false,
    };
  }

  const updated = await client.auth.updateUser({ password });
  if (updated.error) {
    return { ok: false, stage: "update", message: updated.error.message, failure: classifyAuthError(updated.error), passwordUpdated: false };
  }

  let lastError = "Sign-out failed";
  for (let attempt = 0; attempt < SIGN_OUT_ATTEMPTS; attempt += 1) {
    const { error } = await client.auth.signOut({ scope: "global" }).catch((e: unknown) => ({
      error: e instanceof Error ? e : new Error(String(e)),
    }));
    if (!error) return { ok: true };
    lastError = error.message;
  }
  return { ok: false, stage: "signout", message: lastError, passwordUpdated: true };
}

/** Best-effort revocation of a verified recovery session that will not be used (scope local: only this session). */
export async function discardRecoverySession(tokens: RecoveryTokens, client: SupabaseClient = createRecoveryClient()) {
  try {
    const restored = await client.auth.setSession({ access_token: tokens.accessToken, refresh_token: tokens.refreshToken });
    if (!restored.error) await client.auth.signOut({ scope: "local" });
  } catch {
    // The session is unreachable to anyone else and expires on its own.
  }
}
