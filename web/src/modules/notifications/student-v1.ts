import "@tanstack/react-start/server-only";

import { z } from "zod";

import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import { withStudentApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson, snakeKeys } from "@/lib/api/http";
import { studentEmojiSchema } from "@/modules/announcements/validation";

import {
  INBOX_FILTERS,
  listStudentInbox,
  markStudentInboxRead,
  markStudentNotificationRead,
  openStudentAnnouncement,
  reactStudentAnnouncement,
  registerStudentPushDevice,
  unregisterStudentPushDevice,
  type StudentNotificationsError,
} from "./student.server";

/**
 * Bearer `/api/v1/student/*` handlers for notifications, announcements, shared academic notes
 * inbox integration, reactions, and push devices.
 */

const READ = "GET, OPTIONS";
const POST_ONLY = "POST, OPTIONS";
const REACTION_METHODS = "PUT, DELETE, OPTIONS";
const DEVICE_METHODS = "POST, DELETE, OPTIONS";

const inboxQuery = z.object({
  academy_id: z.guid().optional(),
  filter: z.enum(INBOX_FILTERS).default("all"),
  before: z.iso.datetime({ offset: true }).optional(),
  before_id: z.guid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
}).strict().refine((value) => (value.before === undefined) === (value.before_id === undefined));

const readAllBody = z.object({
  academy_id: z.guid().nullable().optional(),
}).strict();

const readOneBody = z.object({
  academy_id: z.guid(),
}).strict();

const announcementQuery = z.object({
  academy_id: z.guid(),
}).strict();

const reactionPutBody = z.object({
  academy_id: z.guid(),
  emoji: studentEmojiSchema,
}).strict();

const pushDeviceBody = z.object({
  platform: z.enum(["ios", "android"]),
  provider: z.enum(["apns", "fcm", "expo"]),
  token: z.string().min(16).max(512).regex(/^[^\s\p{Cc}]+$/u),
  device_id: z.string().min(8).max(128).regex(/^[^\s\p{Cc}]+$/u),
}).strict().refine((value) => (
  value.provider === "expo"
  || (value.platform === "ios" && value.provider === "apns")
  || (value.platform === "android" && value.provider === "fcm")
));

const deviceDeleteQuery = z.object({
  device_id: z.string().min(8).max(128).regex(/^[^\s\p{Cc}]+$/u),
}).strict();

function queryEntries(request: Request): Record<string, string> | null {
  const entries = [...new URL(request.url).searchParams.entries()];
  if (new Set(entries.map(([key]) => key)).size !== entries.length) return null;
  return Object.fromEntries(entries);
}

function fail(context: StaffApiContext, code: StudentNotificationsError): Response {
  switch (code) {
    case "validation":
      return apiError(context, "INVALID_REQUEST");
    case "unauthenticated":
      return apiError(context, "UNAUTHENTICATED");
    case "not_found":
      return apiError(context, "NOT_FOUND");
    case "withdrawn":
      return apiError(context, "ANNOUNCEMENT_WITHDRAWN");
    default:
      return apiError(context, "SERVICE_UNAVAILABLE");
  }
}

/** GET /api/v1/student/notifications — unified inbox (announcements, shared academic notes, and student notifications). */
export const studentNotifications = {
  GET: (request: Request) => withStudentApi(request, READ, "read", async (context) => {
    const raw = queryEntries(request);
    if (!raw) return apiError(context, "INVALID_REQUEST");
    const parsed = inboxQuery.safeParse(raw);
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    const result = await listStudentInbox(context.authority, {
      academyId: parsed.data.academy_id ?? null,
      filter: parsed.data.filter,
      before: parsed.data.before ?? null,
      beforeId: parsed.data.before_id ?? null,
      limit: parsed.data.limit,
    });
    if (!result.ok) return fail(context, result.code);
    return apiJson(context, snakeKeys({
      scope: { academyId: parsed.data.academy_id ?? null, filter: parsed.data.filter },
      timeZone: ACADEMY_TIME_ZONE,
      ...result.data,
    }));
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};

/** POST /api/v1/student/notifications/read-all — marks student announcements, shared academic notes, and notifications read. */
export const studentNotificationsReadAll = {
  POST: (request: Request) => withStudentApi(request, POST_ONLY, "write", async (context) => {
    const body = await readJson(request, 4 * 1024);
    const parsed = body === null ? { success: true as const, data: { academy_id: null } } : readAllBody.safeParse(body);
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    const result = await markStudentInboxRead(context.authority, parsed.data.academy_id ?? null);
    if (!result.ok) return fail(context, result.code);
    return apiJson(context, snakeKeys(result.data));
  }),
  OPTIONS: (request: Request) => preflight(request, POST_ONLY),
};

/** POST /api/v1/student/notifications/{notificationId}/read — marks one non-announcement notification read. */
export const studentNotificationRead = {
  POST: (request: Request, params: { notificationId: string }) => withStudentApi(request, POST_ONLY, "write", async (context) => {
    if (!z.guid().safeParse(params.notificationId).success) return apiError(context, "NOT_FOUND");
    const parsed = readOneBody.safeParse(await readJson(request, 4 * 1024));
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    const result = await markStudentNotificationRead(context.authority, parsed.data.academy_id, params.notificationId);
    if (!result.ok) return fail(context, result.code);
    return apiJson(context, snakeKeys(result.data));
  }),
  OPTIONS: (request: Request) => preflight(request, POST_ONLY),
};

/** GET /api/v1/student/announcements/{announcementId}?academy_id= — opens one announcement (marks read, rechecks linked class). */
export const studentAnnouncementDetail = {
  GET: (request: Request, params: { announcementId: string }) => withStudentApi(request, READ, "read", async (context) => {
    if (!z.guid().safeParse(params.announcementId).success) return apiError(context, "NOT_FOUND");
    const raw = queryEntries(request);
    if (!raw) return apiError(context, "INVALID_REQUEST");
    const parsed = announcementQuery.safeParse(raw);
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    const result = await openStudentAnnouncement(context.authority, parsed.data.academy_id, params.announcementId);
    if (!result.ok) return fail(context, result.code);
    return apiJson(context, snakeKeys({ timeZone: ACADEMY_TIME_ZONE, ...result.data }));
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};

/** PUT/DELETE /api/v1/student/announcements/{announcementId}/reaction — idempotent set/replace/remove curated reaction. */
export const studentAnnouncementReaction = {
  PUT: (request: Request, params: { announcementId: string }) => withStudentApi(request, REACTION_METHODS, "write", async (context) => {
    if (!z.guid().safeParse(params.announcementId).success) return apiError(context, "NOT_FOUND");
    const parsed = reactionPutBody.safeParse(await readJson(request, 4 * 1024));
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    const result = await reactStudentAnnouncement(context.authority, parsed.data.academy_id, params.announcementId, parsed.data.emoji);
    if (!result.ok) return fail(context, result.code);
    return apiJson(context, snakeKeys(result.data));
  }),
  DELETE: (request: Request, params: { announcementId: string }) => withStudentApi(request, REACTION_METHODS, "write", async (context) => {
    if (!z.guid().safeParse(params.announcementId).success) return apiError(context, "NOT_FOUND");
    const raw = queryEntries(request);
    if (!raw) return apiError(context, "INVALID_REQUEST");
    const parsed = announcementQuery.safeParse(raw);
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    const result = await reactStudentAnnouncement(context.authority, parsed.data.academy_id, params.announcementId, null);
    if (!result.ok) return fail(context, result.code);
    return apiJson(context, snakeKeys(result.data));
  }),
  OPTIONS: (request: Request) => preflight(request, REACTION_METHODS),
};

/** POST/DELETE /api/v1/student/push-devices — registers/rotates or unregisters the device's push token. */
export const studentPushDevices = {
  POST: (request: Request) => withStudentApi(request, DEVICE_METHODS, "write", async (context) => {
    const parsed = pushDeviceBody.safeParse(await readJson(request, 4 * 1024));
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    const result = await registerStudentPushDevice(context.authority, {
      platform: parsed.data.platform,
      provider: parsed.data.provider,
      token: parsed.data.token,
      deviceId: parsed.data.device_id,
    });
    if (!result.ok) return fail(context, result.code);
    return apiJson(context, snakeKeys(result.data), 201);
  }),
  DELETE: (request: Request) => withStudentApi(request, DEVICE_METHODS, "write", async (context) => {
    const raw = queryEntries(request);
    if (!raw) return apiError(context, "INVALID_REQUEST");
    const parsed = deviceDeleteQuery.safeParse(raw);
    if (!parsed.success) return apiError(context, "INVALID_REQUEST");
    const result = await unregisterStudentPushDevice(context.authority, parsed.data.device_id);
    if (!result.ok) return fail(context, result.code);
    return apiJson(context, snakeKeys(result.data));
  }),
  OPTIONS: (request: Request) => preflight(request, DEVICE_METHODS),
};
