import { SignInFailure, type AuthAuthority } from "./authority.ts";
import { classifySignInError } from "./classify.ts";
import { isOrdinarySession } from "./jwt.ts";
import type { SerialMutations } from "./localSignOut.ts";

type PasswordResponse = {
  error: unknown;
  data: { session: { access_token: string; user: { id: string } } | null };
};

/**
 * Confirms with Edra's student API that a freshly minted password session is actually accepted before the
 * app exposes an authenticated account. Throws `SignInFailure` when the session is refused or unreadable.
 */
export type VerifySession = (accessToken: string) => Promise<void>;

export type SessionCheckDeps = Readonly<{
  origin: string;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  timeoutMs?: number;
}>;

const DEFAULT_VERIFY_TIMEOUT_MS = 15_000;

/**
 * Single bearer-only probe against `GET /api/v1/student/setup` (no cookies, no redirects, no forced token
 * refresh). A brand-new password token that the database refuses (`EDRA_SESSION_INACTIVE` -> 401) will not
 * become valid after a refresh, so rejecting here prevents entering setup and bouncing back to sign-in.
 */
export function verifyStudentSession(deps: SessionCheckDeps): VerifySession {
  const url = `${deps.origin.replace(/\/+$/, "")}/api/v1/student/setup`;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_VERIFY_TIMEOUT_MS;

  return async (accessToken: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    let text: string;
    try {
      response = await deps.fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
        credentials: "omit",
        redirect: "error",
        signal: controller.signal,
      });
      if (response.redirected) throw new SignInFailure("network");
      text = await response.text();
    } catch (error) {
      if (error instanceof SignInFailure) throw error;
      throw new SignInFailure("network");
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 200) {
      if (!isSetupStatusBody(text)) throw new SignInFailure("other");
      return;
    }
    if (response.status === 401) throw new SignInFailure("sessionNotAllowed");
    if (response.status === 403) {
      const code = errorCodeOf(text);
      if (code === "STUDENT_ACCOUNT_REQUIRED") throw new SignInFailure("studentAccountRequired");
      if (code === "ACCOUNT_PHONE_UNVERIFIED") throw new SignInFailure("phoneNotConfirmed");
      throw new SignInFailure("other");
    }
    if (response.status === 429) throw new SignInFailure("rateLimited");
    throw new SignInFailure("other");
  };
}

export function passwordSignIn(
  mutate: SerialMutations,
  authenticate: (credentials: { phone: string; password: string }) => Promise<PasswordResponse>,
  clearStored: () => Promise<boolean>,
  verifySession?: VerifySession,
): AuthAuthority["signIn"] {
  return (phone, password) => {
    return mutate(async () => {
      let response;
      try {
        response = await authenticate({ phone, password });
      } catch (error) {
        throw new SignInFailure(classifySignInError(error));
      }
      if (response.error) throw new SignInFailure(classifySignInError(response.error));
      const value = response.data.session;
      if (!value) throw new SignInFailure("other");
      if (!isOrdinarySession(value.access_token)) {
        // Never keep a session the server would refuse; it was stored by this call, inside the queue.
        await clearStored();
        throw new SignInFailure("other");
      }
      if (verifySession) {
        try {
          await verifySession(value.access_token);
        } catch (error) {
          // Clear the rejected or unverified session inside the mutation queue before reporting failure.
          await clearStored();
          throw error instanceof SignInFailure ? error : new SignInFailure("other");
        }
      }
      return { userId: value.user.id };
    });
  };
}

function isSetupStatusBody(text: string): boolean {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return false;
  }
  return typeof value === "object" && value !== null && !Array.isArray(value) && typeof (value as { next_step?: unknown }).next_step === "string";
}

function errorCodeOf(text: string): string | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const error = (value as { error?: unknown }).error;
  if (typeof error !== "object" || error === null || Array.isArray(error)) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}
