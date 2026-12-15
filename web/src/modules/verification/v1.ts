import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withPublicApi, withStudentApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson, snakeKeys, type ApiContext, type ApiErrorCode } from "@/lib/api/http";

import * as domain from "./server";

/**
 * Native (`/api/v1`) adapters for inbound WhatsApp verification, documented in
 * docs/api/student-onboarding.openapi.yaml. They call the same services as the web signup and student
 * setup pages; the database owns limits, binding and single use. Signup steps are public and take no
 * credentials; parent links need an ordinary student bearer session and bind to that session's user.
 */

const ENDED = new Set(["expired", "locked", "superseded", "not_found"]);

function signupError(context: ApiContext, error: string) {
  if (error === "use_code") return apiError(context, "SIGNUP_USE_CODE");
  if (error === "invalid_request") return apiError(context, "INVALID_REQUEST");
  if (error === "weak_password") return apiError(context, "WEAK_PASSWORD");
  if (error === "cooldown") return apiError(context, "THROTTLED", { retryAfter: 15 });
  if (error === "rate_limited") return apiError(context, "THROTTLED", { retryAfter: 3600 });
  if (error === "pending") return apiError(context, "VERIFICATION_PENDING");
  if (error === "already_registered") return apiError(context, "ALREADY_REGISTERED");
  if (error === "conflict") return apiError(context, "SIGNUP_CONFLICT");
  if (error === "completed") return apiError(context, "SIGNUP_COMPLETED");
  if (ENDED.has(error)) return apiError(context, "VERIFICATION_ENDED", { details: { status: error } });
  return apiError(context, "SERVICE_UNAVAILABLE");
}

const signupStart = z.object({
  phone: z.string().max(40),
  first_name: z.string().trim().min(1).max(50),
  last_name: z.string().trim().min(1).max(50),
}).strict();

const claimBody = z.object({ claim: z.string().max(100) }).strict();
const completionBody = z.object({ claim: z.string().max(100), password: z.string().max(200) }).strict();

const SIGNUP_METHODS = "POST, OPTIONS";

/** POST /api/v1/student/signup/verifications — opens a signup challenge; nothing is created or sent. */
export const signupVerifications = {
  POST: (request: Request) => withPublicApi(request, SIGNUP_METHODS, async (context) => {
    const body = signupStart.safeParse(await readJson(request, 4096));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    const result = await domain.startSignupVerification({ phone: body.data.phone, fullName: `${body.data.first_name} ${body.data.last_name}` });
    return result.ok ? apiJson(context, snakeKeys(result.data), 201) : signupError(context, result.error);
  }),
  OPTIONS: (request: Request) => preflight(request, SIGNUP_METHODS),
};

/** POST /api/v1/student/signup/verifications/{id}/status — readable only with the claim secret. */
export const signupVerificationStatus = {
  POST: (request: Request, params: { id: string }) => withPublicApi(request, SIGNUP_METHODS, async (context) => {
    const body = claimBody.safeParse(await readJson(request, 4096));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    const result = await domain.readSignupVerification({ id: params.id, claim: body.data.claim });
    return result.ok ? apiJson(context, { status: result.data }) : signupError(context, result.error);
  }),
  OPTIONS: (request: Request) => preflight(request, SIGNUP_METHODS),
};

/**
 * POST /api/v1/student/signup/verifications/{id}/completion — the claim holder sets the password and
 * the account is created with a confirmed phone. No session is returned: the app then signs in with
 * Supabase Auth using the same phone and password.
 */
export const signupVerificationCompletion = {
  POST: (request: Request, params: { id: string }) => withPublicApi(request, SIGNUP_METHODS, async (context) => {
    const body = completionBody.safeParse(await readJson(request, 4096));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    const result = await domain.completeSignupVerification({ id: params.id, claim: body.data.claim, password: body.data.password });
    return result.ok ? apiJson(context, snakeKeys(result.data)) : signupError(context, result.error);
  }),
  OPTIONS: (request: Request) => preflight(request, SIGNUP_METHODS),
};

const PARENT_ERRORS: Record<string, ApiErrorCode> = {
  invalid_phone: "INVALID_REQUEST",
  invalid: "INVALID_REQUEST",
  invalid_request: "INVALID_REQUEST",
  same_phone: "SAME_PHONE",
  already_complete: "SETUP_COMPLETE",
  account_phone_unverified: "ACCOUNT_PHONE_UNVERIFIED",
};

function parentError(context: StaffApiContext, error: string) {
  if (error === "cooldown") return apiError(context, "THROTTLED", { retryAfter: 30 });
  if (error === "rate_limited") return apiError(context, "THROTTLED", { retryAfter: 3600 });
  return apiError(context, PARENT_ERRORS[error] ?? "SERVICE_UNAVAILABLE");
}

const parentStart = z.object({ phone: z.string().max(40) }).strict();
const PARENT_METHODS = "POST, OPTIONS";

/**
 * POST /api/v1/student/setup/parent-verifications — a wa.me link the parent sends from their own
 * number. Unavailable (409 PARENT_LINK_UNAVAILABLE) when inbound verification is not enabled; the app
 * then uses the parent-code fallback.
 */
export const parentVerifications = {
  POST: (request: Request) => withStudentApi(request, PARENT_METHODS, "write", async (context) => {
    if (!domain.parentLinkAvailable()) return apiError(context, "PARENT_LINK_UNAVAILABLE");
    const body = parentStart.safeParse(await readJson(request, 4096));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    const result = await domain.startParentVerificationFor(context.authority.userId, body.data.phone);
    return result.ok ? apiJson(context, snakeKeys(result.data), 201) : parentError(context, result.error);
  }),
  OPTIONS: (request: Request) => preflight(request, PARENT_METHODS),
};

const CURRENT_METHODS = "GET, OPTIONS";

/** GET /api/v1/student/setup/parent-verifications/current — the caller's latest link state (never the link). */
export const currentParentVerification = {
  GET: (request: Request) => withStudentApi(request, CURRENT_METHODS, "read", async (context) => {
    const result = await domain.readParentVerificationFor(context.authority.userId);
    return result.ok ? apiJson(context, snakeKeys(result.data)) : parentError(context, result.error);
  }),
  OPTIONS: (request: Request) => preflight(request, CURRENT_METHODS),
};

const CANCEL_METHODS = "DELETE, OPTIONS";

/** DELETE /api/v1/student/setup/parent-verifications/{id} — withdraws the caller's own open link. Idempotent. */
export const parentVerification = {
  DELETE: (request: Request, params: { id: string }) => withStudentApi(request, CANCEL_METHODS, "write", async (context) => {
    const result = await domain.cancelParentVerificationFor(context.authority.userId, params.id);
    return result.ok ? apiJson(context, { withdrawn: result.data }) : parentError(context, result.error);
  }),
  OPTIONS: (request: Request) => preflight(request, CANCEL_METHODS),
};
