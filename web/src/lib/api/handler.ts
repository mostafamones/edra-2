import "@tanstack/react-start/server-only";

import { AUTH_COOKIE_NAME, isLegacyAuthCookie } from "@/lib/supabase/cookie-policy";
import { bearerAuthority, type Authority } from "@/lib/supabase/authority";
import { apiError, type ApiContext } from "./http";

/** Raised by the database pre-request check (edra_auth.check_request). */
const SESSION_INACTIVE = "EDRA_SESSION_INACTIVE";

/** Per-user fixed windows shared by every server instance. The database owns the actual limits. */
const LIMITS = { read: { limit: 300, windowSeconds: 60 }, write: { limit: 120, windowSeconds: 60 } } as const;

/** `token` is the verified bearer access token, for forwarding to Supabase services as the same user. */
export type StaffApiContext = ApiContext & { authority: Authority; token: string };

/** The bearer token from `Authorization: Bearer <token>`, or null. */
export function bearerToken(header: string | null): string | null {
  const match = /^Bearer[ ]+([A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)$/.exec(header?.trim() ?? "");
  return match ? match[1] : null;
}

/** True when the request also carries a browser auth session cookie. */
export function hasSessionCookie(cookieHeader: string | null): boolean {
  return (cookieHeader ?? "").split(";").some((part) => {
    const name = part.split("=")[0]?.trim() ?? "";
    if (!name) return false;
    return name === AUTH_COOKIE_NAME || name.startsWith(`${AUTH_COOKIE_NAME}.`) || isLegacyAuthCookie(name);
  });
}

function appendServerTiming(response: Response, entries: [string, number][]): Response {
  const value = entries.map(([name, dur]) => `${name};dur=${Math.max(0, dur).toFixed(1)}`).join(", ");
  if (!value) return response;
  try {
    response.headers.set("Server-Timing", value);
    return response;
  } catch {
    const headers = new Headers(response.headers);
    headers.set("Server-Timing", value);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
}

async function runBearerApi(
  request: Request,
  methods: string,
  kind: keyof typeof LIMITS,
  requireStudent: boolean,
  handler: (context: StaffApiContext) => Promise<Response>,
  internalMessage?: string,
): Promise<Response> {
  const startedAt = performance.now();
  const context: ApiContext = { requestId: crypto.randomUUID(), origin: request.headers.get("origin"), methods };
  try {
    const header = request.headers.get("authorization");
    const token = bearerToken(header);
    if (!token) return apiError(context, "UNAUTHENTICATED");
    if (hasSessionCookie(request.headers.get("cookie"))) return apiError(context, "AMBIGUOUS_AUTHENTICATION");
    const authStart = performance.now();
    const authority = await bearerAuthority(token);
    const authDur = performance.now() - authStart;
    if (!authority) return appendServerTiming(apiError(context, "UNAUTHENTICATED"), [["auth", authDur], ["total", performance.now() - startedAt]]);

    const quotaStart = performance.now();
    const { limit, windowSeconds } = LIMITS[kind];
    const quotaPromise = authority.db.rpc("consume_api_quota", { p_bucket: `api:${kind}`, p_limit: limit, p_window_seconds: windowSeconds });
    if (requireStudent) {
      // Run rate-limit and student-account checks in parallel to eliminate a serial upstream round-trip.
      const [quotaResult, staffResult] = await Promise.all([quotaPromise, authority.db.rpc("is_staff_account")]);
      const quotaDur = performance.now() - quotaStart;
      // The database refuses revoked and recovery-only sessions before any statement runs.
      if (quotaResult.error?.code === SESSION_INACTIVE || staffResult.error?.code === SESSION_INACTIVE) {
        return appendServerTiming(apiError(context, "UNAUTHENTICATED"), [["auth", authDur], ["quota", quotaDur], ["total", performance.now() - startedAt]]);
      }
      const quota = quotaResult.data as { allowed?: boolean; retry_after?: number } | null;
      if (quota && quota.allowed === false) return appendServerTiming(apiError(context, "THROTTLED", { retryAfter: quota.retry_after ?? 60 }), [["auth", authDur], ["quota", quotaDur], ["total", performance.now() - startedAt]]);
      if (staffResult.error) return appendServerTiming(apiError(context, "SERVICE_UNAVAILABLE"), [["auth", authDur], ["quota", quotaDur], ["total", performance.now() - startedAt]]);
      if (staffResult.data === true) return appendServerTiming(apiError(context, "STUDENT_ACCOUNT_REQUIRED"), [["auth", authDur], ["quota", quotaDur], ["total", performance.now() - startedAt]]);
      const handlerStart = performance.now();
      const response = await handler({ ...context, authority, token });
      const handlerDur = performance.now() - handlerStart;
      return appendServerTiming(response, [["auth", authDur], ["quota", quotaDur], ["handler", handlerDur], ["total", performance.now() - startedAt]]);
    }

    const { data, error } = await quotaPromise;
    const quotaDur = performance.now() - quotaStart;
    // The database refuses revoked and recovery-only sessions before any statement runs.
    if (error?.code === SESSION_INACTIVE) return appendServerTiming(apiError(context, "UNAUTHENTICATED"), [["auth", authDur], ["quota", quotaDur], ["total", performance.now() - startedAt]]);
    const quota = data as { allowed?: boolean; retry_after?: number } | null;
    // A throttle outage must not block attendance; the domain operation still authorizes.
    if (quota && quota.allowed === false) return appendServerTiming(apiError(context, "THROTTLED", { retryAfter: quota.retry_after ?? 60 }), [["auth", authDur], ["quota", quotaDur], ["total", performance.now() - startedAt]]);

    const handlerStart = performance.now();
    const response = await handler({ ...context, authority, token });
    const handlerDur = performance.now() - handlerStart;
    return appendServerTiming(response, [["auth", authDur], ["quota", quotaDur], ["handler", handlerDur], ["total", performance.now() - startedAt]]);
  } catch {
    return appendServerTiming(apiError(context, "INTERNAL", internalMessage ? { message: internalMessage } : undefined), [["total", performance.now() - startedAt]]);
  }
}

/**
 * Runs an external API handler for a signed-in staff member. Authentication is bearer-only: the
 * token is verified, mixed cookie + bearer requests are rejected, and every request is throttled
 * per user. Academy membership is checked by the domain operation the handler calls.
 */
export async function withStaffApi(
  request: Request, methods: string, kind: keyof typeof LIMITS, handler: (context: StaffApiContext) => Promise<Response>,
  internalMessage?: string,
): Promise<Response> {
  return runBearerApi(request, methods, kind, false, handler, internalMessage);
}

/** Onboarding operations take no Idempotency-Key; each documents its own retry behavior. */
const ONBOARDING_INTERNAL = "Something went wrong. Check the operation's retry guidance before repeating it.";

/**
 * Runs a bearer handler for a signed-in student account. Staff accounts (any membership, suspended
 * included) are refused, as the student web portal does. The check runs as the caller, so the
 * database also refuses revoked and recovery-only sessions here even when the quota call failed open.
 */
export async function withStudentApi(
  request: Request, methods: string, kind: keyof typeof LIMITS, handler: (context: StaffApiContext) => Promise<Response>,
): Promise<Response> {
  return runBearerApi(request, methods, kind, true, handler, ONBOARDING_INTERNAL);
}

/**
 * Runs an unauthenticated endpoint (signup, recovery, invitation preview). These take no account
 * credentials: a request carrying an Authorization header or a browser session cookie is rejected so a
 * signed-in identity can never be mixed into, or inferred from, a public step.
 */
export async function withPublicApi(
  request: Request, methods: string, handler: (context: ApiContext) => Promise<Response>,
): Promise<Response> {
  const context: ApiContext = { requestId: crypto.randomUUID(), origin: request.headers.get("origin"), methods };
  try {
    if (request.headers.has("authorization") || hasSessionCookie(request.headers.get("cookie"))) return apiError(context, "UNEXPECTED_CREDENTIALS");
    return await handler(context);
  } catch {
    return apiError(context, "INTERNAL", { message: ONBOARDING_INTERNAL });
  }
}
