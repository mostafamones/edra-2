import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withStudentApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson, snakeKeys, type ApiErrorCode } from "@/lib/api/http";
import { GLOBAL_LEVELS, globalLevelIdSchema } from "@/modules/academies";
import { parentLinkAvailable, readParentVerificationFor } from "@/modules/verification/server";

import { callStudentOnboarding, type OnboardingAction } from "./onboarding.server";

/**
 * Global student setup for native clients (`/api/v1/student/setup*`), documented in
 * docs/api/student-onboarding.openapi.yaml. Status reads use the caller's own RLS-scoped rows; parent
 * codes and level completion go through the same trusted `student-onboarding` function as the web page.
 */

const LEVELS = GLOBAL_LEVELS.map((level) => ({ id: level.id, stage: level.id.startsWith("secondary") ? "secondary" : "preparatory", label: level.label }));

export type SetupStep = "parent" | "level" | "join" | "done";

export function setupStep(profile: { level_id: string | null; parent_phone_verified_at: string | null } | null, academies: number): SetupStep {
  if (!profile?.parent_phone_verified_at) return "parent";
  if (!profile.level_id) return "level";
  return academies > 0 ? "done" : "join";
}

const READ = "GET, OPTIONS";

/**
 * GET /api/v1/student/setup — what global setup still needs and the verified facts it already has.
 * Verified steps are reused: a verified parent is never asked again, and the level is fixed once set.
 */
export const setup = {
  GET: (request: Request) => withStudentApi(request, READ, "read", async (context) => {
    const db = context.authority.db;
    const [profile, academies, link] = await Promise.all([
      db.from("student_profiles").select("level_id, parent_phone, parent_phone_verified_at").eq("user_id", context.authority.userId).maybeSingle(),
      db.rpc("list_my_student_academies"),
      readParentVerificationFor(context.authority.userId),
    ]);
    if (profile.error || academies.error) return apiError(context, "SERVICE_UNAVAILABLE");
    const row = profile.data as { level_id: string | null; parent_phone: string | null; parent_phone_verified_at: string | null } | null;
    const count = Array.isArray(academies.data) ? academies.data.length : 0;
    const verified = Boolean(row?.parent_phone_verified_at);
    return apiJson(context, {
      next_step: setupStep(row, count),
      parent: { phone: verified ? row!.parent_phone : null, verified },
      level_id: row?.level_id ?? null,
      connected_academy_count: count,
      parent_methods: parentLinkAvailable() ? ["whatsapp_link", "code"] : ["code"],
      parent_link: link.ok ? snakeKeys(link.data) : null,
      levels: LEVELS,
    });
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};

const ONBOARDING_ERRORS: Record<string, ApiErrorCode> = {
  not_authenticated: "UNAUTHENTICATED",
  account_phone_unverified: "ACCOUNT_PHONE_UNVERIFIED",
  account_phone_missing: "ACCOUNT_PHONE_UNVERIFIED",
  invalid_request: "INVALID_REQUEST",
  invalid_phone: "INVALID_REQUEST",
  invalid: "INVALID_REQUEST",
  invalid_level: "INVALID_REQUEST",
  same_phone: "SAME_PHONE",
  already_complete: "SETUP_COMPLETE",
  invalid_code: "INVALID_CODE",
  used: "INVALID_CODE",
  expired: "INVALID_CODE",
  locked: "INVALID_CODE",
  profile_incomplete: "PROFILE_INCOMPLETE",
  unsupported_recipient: "UNSUPPORTED_RECIPIENT",
  delivery_failed: "DELIVERY_FAILED",
};

async function forward(context: StaffApiContext, action: OnboardingAction, pick: (body: Record<string, unknown>) => unknown, status = 200) {
  const result = await callStudentOnboarding(context.token, action);
  if (result.ok) return apiJson(context, snakeKeys(pick(result.body)), status);
  if (result.error === "cooldown") return apiError(context, "THROTTLED", { retryAfter: 60 });
  if (result.error === "rate_limited") return apiError(context, "THROTTLED", { retryAfter: 3600 });
  const code = ONBOARDING_ERRORS[result.error];
  if (!code) return apiError(context, "SERVICE_UNAVAILABLE");
  // Code failures name the reason so the app can offer a new code (expired, locked, used) or a retry.
  return apiError(context, code, code === "INVALID_CODE" ? { details: { reason: result.error === "invalid_code" ? "incorrect" : result.error } } : undefined);
}

const levelBody = z.object({ level_id: globalLevelIdSchema }).strict();
const WRITE = "PUT, OPTIONS";

/** PUT /api/v1/student/setup/level — sets the account's school level once, after parent verification. Idempotent for the same level. */
export const level = {
  PUT: (request: Request) => withStudentApi(request, WRITE, "write", async (context) => {
    const body = levelBody.safeParse(await readJson(request, 4096));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    return forward(context, { action: "complete", levelId: body.data.level_id }, () => ({ level_id: body.data.level_id }));
  }),
  OPTIONS: (request: Request) => preflight(request, WRITE),
};

const phoneBody = z.object({ phone: z.string().max(40) }).strict();
const codeBody = z.object({ code: z.string().regex(/^\d{6}$/) }).strict();
const POST = "POST, OPTIONS";

/** POST /api/v1/student/setup/parent-codes — sends a six-digit WhatsApp code to the parent number (code fallback). */
export const parentCodes = {
  POST: (request: Request) => withStudentApi(request, POST, "write", async (context) => {
    const body = phoneBody.safeParse(await readJson(request, 4096));
    if (!body.success) return apiError(context, "INVALID_REQUEST");
    return forward(context, { action: "request", phone: body.data.phone }, (value) => value.challenge, 201);
  }),
  OPTIONS: (request: Request) => preflight(request, POST),
};

/** GET /api/v1/student/setup/parent-codes/current — the open code challenge, if any, and when another may be sent. */
export const currentParentCode = {
  GET: (request: Request) => withStudentApi(request, READ, "read", async (context) =>
    forward(context, { action: "status" }, (value) => ({ challenge: value.challenge ?? null, retryAt: value.retryAt ?? null }))),
  OPTIONS: (request: Request) => preflight(request, READ),
};

/** POST /api/v1/student/setup/parent-codes/{id}/verification — verifies the code; sets the verified parent contact. */
export const parentCodeVerification = {
  POST: (request: Request, params: { id: string }) => withStudentApi(request, POST, "write", async (context) => {
    const body = codeBody.safeParse(await readJson(request, 4096));
    if (!body.success || !z.guid().safeParse(params.id).success) return apiError(context, "INVALID_REQUEST");
    return forward(context, { action: "verify", challengeId: params.id, code: body.data.code }, () => ({ verified: true }));
  }),
  OPTIONS: (request: Request) => preflight(request, POST),
};

const DELETE = "DELETE, OPTIONS";

/** DELETE /api/v1/student/setup/parent-codes/{id} — invalidates the caller's own code challenge. Idempotent. */
export const parentCode = {
  DELETE: (request: Request, params: { id: string }) => withStudentApi(request, DELETE, "write", async (context) => {
    if (!z.guid().safeParse(params.id).success) return apiError(context, "INVALID_REQUEST");
    return forward(context, { action: "invalidate", challengeId: params.id }, () => ({ invalidated: true }));
  }),
  OPTIONS: (request: Request) => preflight(request, DELETE),
};
