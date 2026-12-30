import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withStaffApi, withStudentApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson, snakeKeys, type ApiErrorCode } from "@/lib/api/http";

import { deleteAccountFor, removeAvatarFor, saveProfileFor, uploadAvatarFor } from "./operations.server";
import { callAccountEdge } from "./edge.server";
import {
  PLAYBACK_SPEEDS,
  REMINDER_MINUTES,
  readAccount,
  readStudentAccount,
  saveAccountPreferencesFor,
  saveStudentPreferencesFor,
  signAvatarFor,
} from "./server";
import { accountName } from "./validation";

/** Maximum uploaded cropped avatar size (matches web `encodeAvatar` 900 KB limit + margin). */
const MAX_AVATAR_BYTES = 900 * 1024;
const AVATAR_VERSION = /^[0-9a-f]{32}$/;

const READ_PATCH = "GET, PATCH, OPTIONS";
const POST_DELETE = "POST, DELETE, OPTIONS";
const PATCH_ONLY = "PATCH, OPTIONS";
const POST_ONLY = "POST, OPTIONS";
const GET_POST = "GET, POST, OPTIONS";

const namesBody = z.object({
  full_name: z.string(),
  display_name: z.string().nullable(),
}).strict();

const deletionBody = z.object({
  confirmation: z.string().max(120),
}).strict();

const speedSchema = z.number().refine((v) => (PLAYBACK_SPEEDS as readonly number[]).includes(v), "invalid_speed");
const reminderSchema = z.number().int().refine((v) => (REMINDER_MINUTES as readonly number[]).includes(v), "invalid_reminder");

const preferencesBody = z.object({
  time_format: z.enum(["12h", "24h"]).optional(),
  auto_advance: z.boolean().optional(),
  playback_speed: speedSchema.optional(),
  push_classes: z.boolean().optional(),
  push_assignments: z.boolean().optional(),
  push_exams: z.boolean().optional(),
  push_announcements: z.boolean().optional(),
  class_reminder_minutes: reminderSchema.optional(),
  save_recent_searches: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "empty_patch");

const codeString = z.string().regex(/^\d{6}$/);

const contactActionBody = <P extends [string, ...string[]]>(purposes: P) => z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), purpose: z.enum(purposes), phone: z.string().min(1).max(40) }).strict(),
  z.object({ action: z.literal("resend"), operation_id: z.guid() }).strict(),
  z.object({ action: z.literal("verify"), operation_id: z.guid(), code: codeString }).strict(),
  z.object({ action: z.literal("complete"), operation_id: z.guid() }).strict(),
  z.object({ action: z.literal("cancel"), operation_id: z.guid() }).strict(),
]);
const studentContactBody = contactActionBody(["login_phone", "parent_phone"]);
/** Staff accounts have no parent phone. */
const accountContactBody = contactActionBody(["login_phone"]);

const accountPreferencesBody = z.object({
  time_format: z.enum(["12h", "24h"]).optional(),
  push_messages: z.boolean().optional(),
  push_mentions: z.boolean().optional(),
  push_added: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "empty_patch");

type ApiWrapper = typeof withStaffApi;

const passwordActionBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("request") }).strict(),
  z.object({ action: z.literal("verify"), challenge_id: z.guid(), code: codeString }).strict(),
  z.object({ action: z.literal("complete"), challenge_id: z.guid(), password: z.string().min(1).max(200) }).strict(),
  z.object({ action: z.literal("cancel"), challenge_id: z.guid() }).strict(),
]);

function mapDbError(context: StaffApiContext, error: unknown): Response {
  const err = error as { code?: string; message?: string } | null;
  if (err?.code === "EDRA_SESSION_INACTIVE" || err?.message === "not_authenticated") return apiError(context, "UNAUTHENTICATED");
  if (err?.code === "23503") return apiError(context, "PROFILE_INCOMPLETE");
  return apiError(context, "SERVICE_UNAVAILABLE");
}

const EDGE_ERROR_CODES: Record<string, ApiErrorCode> = {
  not_authenticated: "UNAUTHENTICATED",
  session_inactive: "UNAUTHENTICATED",
  phone_unverified: "ACCOUNT_PHONE_UNVERIFIED",
  not_student: "FORBIDDEN",
  invalid_request: "INVALID_REQUEST",
  invalid_phone: "INVALID_REQUEST",
  invalid_password: "WEAK_PASSWORD",
  password_rejected: "WEAK_PASSWORD",
  same_phone: "SAME_PHONE",
  parent_phone: "SAME_PHONE",
  account_phone: "SAME_PHONE",
  phone_taken: "ALREADY_REGISTERED",
  invalid_code: "INVALID_CODE",
  expired: "INVALID_CODE",
  locked: "INVALID_CODE",
  used: "INVALID_CODE",
  invalid: "INVALID_CODE",
  ended: "ACCOUNT_CONFLICT",
  stale: "ACCOUNT_CONFLICT",
  busy: "ACCOUNT_CONFLICT",
  unsent: "INVALID_REQUEST",
  unverified: "INVALID_REQUEST",
  delivery_failed: "DELIVERY_FAILED",
  delivery_unavailable: "SERVICE_UNAVAILABLE",
  commit_failed: "SERVICE_UNAVAILABLE",
  uncertain: "SERVICE_UNAVAILABLE",
};

async function forwardEdge(
  context: StaffApiContext,
  name: "account-contact" | "account-password",
  payload: Record<string, string>,
): Promise<Response> {
  const result = await callAccountEdge(name, context.token, payload);
  if (result.ok) return apiJson(context, snakeKeys(result.body));
  if (result.error === "cooldown") {
    return apiError(context, "THROTTLED", {
      retryAfter: retryAfterSeconds(result.retryAt) ?? 60,
      details: { reason: "cooldown", retry_at: result.retryAt },
    });
  }
  if (result.error === "rate_limited") {
    return apiError(context, "THROTTLED", {
      retryAfter: retryAfterSeconds(result.retryAt) ?? 3600,
      details: { reason: "rate_limited", retry_at: result.retryAt },
    });
  }
  const code = EDGE_ERROR_CODES[result.error] ?? "SERVICE_UNAVAILABLE";
  return apiError(context, code, {
    details: { reason: result.error, ...(result.retryAt ? { retry_at: result.retryAt } : {}) },
    ...(result.message && result.error === "password_rejected" ? { message: result.message } : {}),
  });
}

function retryAfterSeconds(iso: string | null): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - Date.now();
  return Number.isFinite(ms) && ms > 0 ? Math.max(1, Math.ceil(ms / 1000)) : null;
}

function saveNames(wrap: ApiWrapper) {
  return (request: Request) => wrap(request, READ_PATCH, "write", async (context) => {
    const parsed = namesBody.safeParse(await readJson(request, 8 * 1024));
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    const result = await saveProfileFor(context.authority, {
      fullName: parsed.data.full_name,
      displayName: parsed.data.display_name,
    });
    if (!result.ok) {
      if (result.fieldErrors) {
        return apiError(context, "INVALID_REQUEST", {
          message: result.message,
          details: { field_errors: snakeKeys(result.fieldErrors) },
        });
      }
      return apiError(context, "SERVICE_UNAVAILABLE", { message: result.message });
    }
    return apiJson(context, snakeKeys({
      fullName: result.fullName,
      displayName: result.displayName,
      name: accountName({ full_name: result.fullName, display_name: result.displayName }),
    }));
  });
}

/** Square cropped avatar upload/removal, identical for every bearer account surface. */
function avatarHandlers(wrap: ApiWrapper) {
  return {
    POST: (request: Request) => wrap(request, POST_DELETE, "write", async (context) => {
      const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
      if (!contentType.startsWith("multipart/form-data")) return apiError(context, "UNSUPPORTED_MEDIA");
      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        return apiError(context, "INVALID_REQUEST");
      }
      const file = form.get("file");
      const expectedRaw = form.get("expected");
      if (!(file instanceof Blob) || (expectedRaw !== null && typeof expectedRaw !== "string")) {
        return apiError(context, "INVALID_REQUEST", { message: "Choose an image to upload." });
      }
      if (file.size === 0 || file.size > MAX_AVATAR_BYTES) {
        return apiError(context, "ATTACHMENT_TOO_LARGE", { message: "Image must be 900 KB or smaller." });
      }
      const expected = expectedRaw && expectedRaw.length > 0 ? expectedRaw : null;
      if (expected !== null && !AVATAR_VERSION.test(expected)) {
        return apiError(context, "INVALID_REQUEST");
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = await uploadAvatarFor(context.authority, bytes, expected, { matchByVersion: true });
      if (!result.ok) {
        if (result.unauthenticated) return apiError(context, "UNAUTHENTICATED");
        if (result.conflict) {
          const current = await signAvatarFor(context.authority, result.avatarPath ?? null);
          return apiError(context, "ACCOUNT_CONFLICT", {
            message: result.message,
            details: { reason: "avatar_conflict", current: snakeKeys(current) },
          });
        }
        if (result.message.includes("JPEG, PNG or WebP")) {
          return apiError(context, "UNSUPPORTED_MEDIA", { message: result.message });
        }
        return apiError(context, "SERVICE_UNAVAILABLE", { message: result.message });
      }
      const signed = await signAvatarFor(context.authority, result.avatarPath);
      return apiJson(context, snakeKeys(signed));
    }),
    DELETE: (request: Request) => wrap(request, POST_DELETE, "write", async (context) => {
      const expectedParam = new URL(request.url).searchParams.get("expected");
      const expected = expectedParam && expectedParam.length > 0 ? expectedParam : null;
      if (expected !== null && !AVATAR_VERSION.test(expected)) return apiError(context, "INVALID_REQUEST");
      const result = await removeAvatarFor(context.authority, expected, { matchByVersion: true });
      if (!result.ok) {
        if (result.unauthenticated) return apiError(context, "UNAUTHENTICATED");
        if (result.conflict) {
          const current = await signAvatarFor(context.authority, result.avatarPath ?? null);
          return apiError(context, "ACCOUNT_CONFLICT", {
            message: result.message,
            details: { reason: "avatar_conflict", current: snakeKeys(current) },
          });
        }
        return apiError(context, "SERVICE_UNAVAILABLE", { message: result.message });
      }
      return apiJson(context, { avatar_url: null, avatar_expires_at: null, avatar_version: null });
    }),
    OPTIONS: (request: Request) => preflight(request, POST_DELETE),
  };
}

/** Verified phone changes through `account-contact`; `body` limits which purposes the surface accepts. */
function contactHandlers(wrap: ApiWrapper, body: typeof studentContactBody | typeof accountContactBody) {
  return {
    GET: (request: Request) => wrap(request, GET_POST, "read", (context) =>
      forwardEdge(context, "account-contact", { action: "status" }),
    ),
    POST: (request: Request) => wrap(request, GET_POST, "write", async (context) => {
      const parsed = body.safeParse(await readJson(request, 4 * 1024));
      if (!parsed.success) return apiError(context, "INVALID_REQUEST");
      const data = parsed.data;
      switch (data.action) {
        case "start":
          return forwardEdge(context, "account-contact", { action: "start", purpose: data.purpose, phone: data.phone });
        case "resend":
          return forwardEdge(context, "account-contact", { action: "resend", operationId: data.operation_id });
        case "verify":
          return forwardEdge(context, "account-contact", { action: "verify", operationId: data.operation_id, code: data.code });
        case "complete":
          return forwardEdge(context, "account-contact", { action: "complete", operationId: data.operation_id });
        case "cancel":
          return forwardEdge(context, "account-contact", { action: "cancel", operationId: data.operation_id });
      }
    }),
    OPTIONS: (request: Request) => preflight(request, GET_POST),
  };
}

/** Account deletion: the shared `deleteAccount` anonymization after exact phrase confirmation. */
function deletionHandlers(wrap: ApiWrapper) {
  return {
    POST: (request: Request) => wrap(request, POST_ONLY, "write", async (context) => {
      const parsed = deletionBody.safeParse(await readJson(request, 4 * 1024));
      if (!parsed.success) return apiError(context, "INVALID_REQUEST");
      const result = await deleteAccountFor(context.authority, parsed.data.confirmation, { signOutLocal: false });
      if (!result.ok) {
        if (result.reason === "invalid_confirmation") {
          return apiError(context, "INVALID_REQUEST", { message: result.message, details: { reason: result.reason } });
        }
        if (result.reason === "owner_must_transfer") {
          return apiError(context, "ACCOUNT_CONFLICT", { message: result.message, details: { reason: result.reason } });
        }
        return apiError(context, "SERVICE_UNAVAILABLE", { message: result.message });
      }
      return apiJson(context, { deleted: true });
    }),
    OPTIONS: (request: Request) => preflight(request, POST_ONLY),
  };
}

/** GET & PATCH /api/v1/student/account — read global student profile + preferences, or update names. */
export const studentAccount = {
  GET: (request: Request) => withStudentApi(request, READ_PATCH, "read", async (context) => {
    try {
      const snapshot = await readStudentAccount(context.authority);
      return apiJson(context, snakeKeys(snapshot));
    } catch (error) {
      return mapDbError(context, error);
    }
  }),
  PATCH: saveNames(withStudentApi),
  OPTIONS: (request: Request) => preflight(request, READ_PATCH),
};

/** POST /api/v1/student/account/deletion — anonymize the caller's account after exact phrase confirmation. */
export const studentAccountDeletion = deletionHandlers(withStudentApi);

/** POST & DELETE /api/v1/student/account/avatar — upload a square cropped avatar or remove the current one. */
export const studentAccountAvatar = avatarHandlers(withStudentApi);

/** PATCH /api/v1/student/account/preferences — update time format and student app preferences. */
export const studentAccountPreferences = {
  PATCH: (request: Request) => withStudentApi(request, PATCH_ONLY, "write", async (context) => {
    const parsed = preferencesBody.safeParse(await readJson(request, 8 * 1024));
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    try {
      const preferences = await saveStudentPreferencesFor(context.authority, {
        timeFormat: parsed.data.time_format,
        autoAdvance: parsed.data.auto_advance,
        playbackSpeed: parsed.data.playback_speed as (typeof PLAYBACK_SPEEDS)[number] | undefined,
        pushClasses: parsed.data.push_classes,
        pushAssignments: parsed.data.push_assignments,
        pushExams: parsed.data.push_exams,
        pushAnnouncements: parsed.data.push_announcements,
        classReminderMinutes: parsed.data.class_reminder_minutes as (typeof REMINDER_MINUTES)[number] | undefined,
        saveRecentSearches: parsed.data.save_recent_searches,
      });
      return apiJson(context, { preferences: snakeKeys(preferences) });
    } catch (error) {
      return mapDbError(context, error);
    }
  }),
  OPTIONS: (request: Request) => preflight(request, PATCH_ONLY),
};

/** GET & POST /api/v1/student/account/contacts — verified login/parent phone changes via account-contact. */
export const studentAccountContacts = contactHandlers(withStudentApi, studentContactBody);

/** POST /api/v1/student/account/password — verified password change via account-password (keeps current session). */
export const studentAccountPassword = {
  POST: (request: Request) => withStudentApi(request, POST_ONLY, "write", async (context) => {
    const parsed = passwordActionBody.safeParse(await readJson(request, 4 * 1024));
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    const data = parsed.data;
    switch (data.action) {
      case "request":
        return forwardEdge(context, "account-password", { action: "request" });
      case "verify":
        return forwardEdge(context, "account-password", { action: "verify", challengeId: data.challenge_id, code: data.code });
      case "complete":
        return forwardEdge(context, "account-password", { action: "complete", challengeId: data.challenge_id, password: data.password });
      case "cancel":
        return forwardEdge(context, "account-password", { action: "cancel", challengeId: data.challenge_id });
    }
  }),
  OPTIONS: (request: Request) => preflight(request, POST_ONLY),
};

/*
 * Staff app account settings (`/api/v1/account*`): any signed-in account, no academy needed. Same
 * profile, avatar and contact rules as the student surface; preferences are the shared time format
 * plus concern push choices.
 */

/** GET & PATCH /api/v1/account — read the caller's global profile + staff preferences, or update names. */
export const account = {
  GET: (request: Request) => withStaffApi(request, READ_PATCH, "read", async (context) => {
    try {
      return apiJson(context, snakeKeys(await readAccount(context.authority)));
    } catch (error) {
      return mapDbError(context, error);
    }
  }),
  PATCH: saveNames(withStaffApi),
  OPTIONS: (request: Request) => preflight(request, READ_PATCH),
};

/** POST & DELETE /api/v1/account/avatar — same behaviour as the student avatar endpoints. */
export const accountAvatar = avatarHandlers(withStaffApi);

/** POST /api/v1/account/deletion — the staff app's account deletion; owners are refused until they transfer. */
export const accountDeletion = deletionHandlers(withStaffApi);

/** GET & POST /api/v1/account/contacts — verified login phone change via account-contact. */
export const accountContacts = contactHandlers(withStaffApi, accountContactBody);

/** PATCH /api/v1/account/preferences — time format and staff concern push preferences. */
export const accountPreferences = {
  PATCH: (request: Request) => withStaffApi(request, PATCH_ONLY, "write", async (context) => {
    const parsed = accountPreferencesBody.safeParse(await readJson(request, 4 * 1024));
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    try {
      const preferences = await saveAccountPreferencesFor(context.authority, {
        timeFormat: parsed.data.time_format,
        pushMessages: parsed.data.push_messages,
        pushMentions: parsed.data.push_mentions,
        pushAdded: parsed.data.push_added,
      });
      return apiJson(context, { preferences: snakeKeys(preferences) });
    } catch (error) {
      return mapDbError(context, error);
    }
  }),
  OPTIONS: (request: Request) => preflight(request, PATCH_ONLY),
};
