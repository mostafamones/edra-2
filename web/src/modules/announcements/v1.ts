import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withStaffApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson, snakeKeys, type ApiErrorCode } from "@/lib/api/http";

import type { AnnouncementErrorCode, AnnouncementResult } from "./errors";
import * as domain from "./server";

/**
 * The announcement part of the bearer `/api/v1` contract (snake_case JSON), documented in
 * docs/api/announcements.openapi.yaml. Every handler calls the same domain operations as the web app, as the token's
 * user, so membership, role, authorship, instructor scope, tenant and year rules stay in the database. Staff only:
 * students and parents have no bearer access to announcements.
 */

const CODES: Record<AnnouncementErrorCode, ApiErrorCode> = {
  validation: "INVALID_REQUEST",
  forbidden: "FORBIDDEN",
  not_permitted: "NOT_PERMITTED",
  author_unavailable: "NOT_PERMITTED",
  no_scope: "NO_ANNOUNCEMENT_SCOPE",
  audience_rejected: "AUDIENCE_REJECTED",
  target_unavailable: "TARGET_UNAVAILABLE",
  class_unavailable: "RECORD_UNAVAILABLE",
  record_unavailable: "RECORD_UNAVAILABLE",
  record_released: "RECORD_RELEASED",
  no_recipients: "NO_RECIPIENTS",
  year_closed: "YEAR_CLOSED",
  not_found: "NOT_FOUND",
  stale: "ANNOUNCEMENT_STALE",
  invalid_state: "ANNOUNCEMENT_STATE",
  withdrawn: "ANNOUNCEMENT_WITHDRAWN",
  student_unavailable: "NOT_FOUND",
  unavailable: "INTERNAL",
};

/** Storage paths of avatars are internal; the contract omits them. */
const withoutAvatarPaths = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutAvatarPaths);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "avatarPath").map(([key, item]) => [key, withoutAvatarPaths(item)]));
};

async function answer<T>(context: StaffApiContext, result: AnnouncementResult<T>, status = 200, pick: (value: T) => unknown = (value) => value) {
  if (result.ok) return apiJson(context, snakeKeys(withoutAvatarPaths(pick(result.data))), status);
  const code = CODES[result.code];
  return apiError(context, code, code === "INTERNAL" || code === "FORBIDDEN" ? undefined : { message: result.message });
}

const camelKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(camelKeys);
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), camelKeys(item)]));
  }
  return value;
};
async function body(request: Request) {
  const value = await readJson(request);
  return value && typeof value === "object" && !Array.isArray(value) ? camelKeys(value) as Record<string, unknown> : null;
}
const query = (request: Request) => Object.fromEntries(new URL(request.url).searchParams);

type Params = Record<string, string>;
type Run = (context: StaffApiContext, request: Request, params: Params) => Promise<Response>;
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
function route<M extends Method>(methods: string, handlers: Record<M, ["read" | "write", Run]>) {
  const out = {} as Record<M, (request: Request, params: Params) => Promise<Response>>;
  for (const method of Object.keys(handlers) as M[]) {
    const [kind, run] = handlers[method];
    out[method] = (request, params) => withStaffApi(request, methods, kind, (context) => {
      if (!Object.values(params).every((value) => z.guid().safeParse(value).success)) return Promise.resolve(apiError(context, "NOT_FOUND"));
      return run(context, request, params);
    });
  }
  return { ...out, OPTIONS: (request: Request) => preflight(request, methods) };
}
const invalid = (context: StaffApiContext) => Promise.resolve(apiError(context, "INVALID_REQUEST"));

/** `Idempotency-Key` (a UUID) is the create identity: a retried create returns the stored announcement. */
const idempotencyKey = (request: Request) => {
  const value = request.headers.get("idempotency-key")?.trim() ?? "";
  return z.guid().safeParse(value).success ? value : null;
};

const listQuery = z.object({
  box: z.enum(["sent", "drafts", "received"]).default("sent"),
  status: z.enum(["published", "withdrawn", "draft", "scheduled", "failed"]).optional(),
  before: z.iso.datetime({ offset: true }).optional(), before_id: z.guid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
  q: z.string().max(100).default(""),
}).refine((value) => (value.before === undefined) === (value.before_id === undefined));

/** /api/v1/academies/{academyId}/announcements */
export const announcements = route("GET, POST, OPTIONS", {
  GET: ["read", async (context, request, { academyId }) => {
    const q = listQuery.safeParse(query(request));
    if (!q.success) return invalid(context);
    return answer(context, await domain.listAnnouncements({
      academyId, box: q.data.box, status: q.data.status ?? null, cursor: q.data.before ? { before: q.data.before, beforeId: q.data.before_id! } : null, limit: q.data.limit, query: q.data.q,
    }, context.authority));
  }],
  POST: ["write", async (context, request, { academyId }) => {
    const id = idempotencyKey(request);
    const input = await body(request);
    if (!id) return Promise.resolve(apiError(context, "INVALID_REQUEST", { message: "Send an Idempotency-Key header containing a UUID; it becomes the announcement id. Reuse it when retrying." }));
    if (!input) return invalid(context);
    const result = await domain.saveAnnouncement({
      academyId, id, expectedVersion: null, action: input.action ?? "draft", scheduledFor: input.scheduledFor ?? null, input: input.announcement,
    }, context.authority);
    return answer(context, result, 201);
  }],
});

/** The shared staff record search resolves visibility and pending publication as this caller. */
export const records = route("GET, OPTIONS", {
  GET: ["read", async (context, request, { academyId }) => {
    const params = z.object({ q: z.string().max(100).default(""), offset: z.coerce.number().int().min(0).max(10_000).default(0) }).safeParse(query(request));
    if (!params.success) return invalid(context);
    return answer(context, await domain.searchRecords({ academyId, query: params.data.q, offset: params.data.offset }, context.authority));
  }],
});

const occurrence = z.union([
  z.strictObject({ session_id: z.guid() }),
  z.strictObject({ schedule_id: z.guid(), date: z.iso.date(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
]);

export const prefill = route("GET, OPTIONS", {
  GET: ["read", async (context, request, { academyId }) => {
    const params = occurrence.safeParse(query(request));
    if (!params.success) return invalid(context);
    const source = "session_id" in params.data ? { sessionId: params.data.session_id }
      : { scheduleId: params.data.schedule_id, date: params.data.date, time: params.data.time };
    const result = await domain.classPrefill({ academyId, ...source }, context.authority);
    if (result.ok && !result.data) return apiError(context, "RECORD_UNAVAILABLE");
    return answer(context, result);
  }],
});

export const context = route("GET, OPTIONS", {
  GET: ["read", async (context, _request, { academyId }) => answer(context, await domain.getStaffContext({ academyId }, context.authority))],
});

export const unread = route("GET, OPTIONS", {
  GET: ["read", async (context, _request, { academyId }) => answer(context, await domain.unreadCount({ academyId }, context.authority), 200, (unread) => ({ unread }))],
});

/** GET …/announcements/audience?q=&kind= searches; POST …/announcements/audience previews deduplicated counts. */
export const audience = route("GET, POST, OPTIONS", {
  GET: ["read", async (context, request, { academyId }) => {
    const q = z.object({ q: z.string().max(100).default(""), kind: z.enum(["level", "group", "session", "class", "assignment", "exam", "student"]).optional() }).safeParse(query(request));
    if (!q.success) return invalid(context);
    return answer(context, await domain.searchAudience({ academyId, query: q.data.q, kind: q.data.kind ?? null }, context.authority), 200, (items) => ({ items }));
  }],
  POST: ["read", async (context, request, { academyId }) => {
    const input = await body(request);
    if (!input) return invalid(context);
    return answer(context, await domain.previewAudience({ academyId, audience: input }, context.authority));
  }],
});

/** /api/v1/academies/{academyId}/announcements/{announcementId} */
export const announcement = route("GET, PATCH, DELETE, OPTIONS", {
  GET: ["read", async (context, _request, { academyId, announcementId }) => answer(context, await domain.getAnnouncement({ academyId, id: announcementId }, context.authority))],
  // Edits an unpublished announcement and applies its action: draft, schedule (with scheduled_for) or publish.
  PATCH: ["write", async (context, request, { academyId, announcementId }) => {
    const input = await body(request);
    if (!input) return invalid(context);
    return answer(context, await domain.saveAnnouncement({
      academyId, id: announcementId, expectedVersion: input.expectedVersion, action: input.action ?? "draft", scheduledFor: input.scheduledFor ?? null, input: input.announcement,
    }, context.authority));
  }],
  DELETE: ["write", async (context, request, { academyId, announcementId }) => {
    const version = z.coerce.number().int().min(1).safeParse(new URL(request.url).searchParams.get("expected_version"));
    if (!version.success) return invalid(context);
    const result = await domain.deleteAnnouncement({ academyId, id: announcementId, expectedVersion: version.data }, context.authority);
    return result.ok ? new Response(null, { status: 204, headers: { "Cache-Control": "no-store", "X-Request-Id": context.requestId } }) : answer(context, result);
  }],
});

const versioned = async (request: Request) => {
  const input = await body(request);
  const version = z.number().int().min(1).safeParse(input?.expectedVersion);
  return version.success ? { input: input!, expectedVersion: version.data } : null;
};

/** DELETE …/{announcementId}/schedule returns a scheduled or failed announcement to draft. */
export const schedule = route("DELETE, OPTIONS", {
  DELETE: ["write", async (context, request, { academyId, announcementId }) => {
    const version = z.coerce.number().int().min(1).safeParse(new URL(request.url).searchParams.get("expected_version"));
    if (!version.success) return invalid(context);
    return answer(context, await domain.cancelSchedule({ academyId, id: announcementId, expectedVersion: version.data }, context.authority));
  }],
});

/** POST …/{announcementId}/correction: title and body of a published announcement; the audience stays fixed. */
export const correction = route("POST, OPTIONS", {
  POST: ["write", async (context, request, { academyId, announcementId }) => {
    const parsed = await versioned(request);
    if (!parsed) return invalid(context);
    return answer(context, await domain.correctAnnouncement({
      academyId, id: announcementId, expectedVersion: parsed.expectedVersion, title: parsed.input.title, body: parsed.input.body,
    }, context.authority));
  }],
});

export const withdrawal = route("POST, OPTIONS", {
  POST: ["write", async (context, request, { academyId, announcementId }) => {
    const parsed = await versioned(request);
    if (!parsed) return invalid(context);
    return answer(context, await domain.withdrawAnnouncement({ academyId, id: announcementId, expectedVersion: parsed.expectedVersion }, context.authority));
  }],
});

/** POST …/{announcementId}/read: a staff recipient's read receipt (staff announcements). */
export const read = route("POST, OPTIONS", {
  POST: ["write", async (context, _request, { academyId, announcementId }) => {
    const result = await domain.markRead({ academyId, id: announcementId }, context.authority);
    return result.ok ? new Response(null, { status: 204, headers: { "Cache-Control": "no-store", "X-Request-Id": context.requestId } }) : answer(context, result);
  }],
});

/** PUT …/{announcementId}/reaction { emoji } sets or replaces; DELETE removes. Staff recipients only. */
export const reaction = route("PUT, DELETE, OPTIONS", {
  PUT: ["write", async (context, request, { academyId, announcementId }) => {
    const input = await body(request);
    if (!input || typeof input.emoji !== "string") return invalid(context);
    return answer(context, await domain.setReaction({ academyId, id: announcementId, emoji: input.emoji }, context.authority));
  }],
  DELETE: ["write", async (context, _request, { academyId, announcementId }) =>
    answer(context, await domain.setReaction({ academyId, id: announcementId, emoji: null }, context.authority))],
});

/** GET …/{announcementId}/reactions: reaction identities, for the author, management and staff-announcement recipients. */
export const reactions = route("GET, OPTIONS", {
  GET: ["read", async (context, _request, { academyId, announcementId }) =>
    answer(context, await domain.listReactors({ academyId, id: announcementId }, context.authority), 200, (items) => ({ items }))],
});

/** GET/PUT /api/v1/academies/{academyId}/staff/{userId}/announcement-scope: an instructor's publishing scope (management). */
export const scope = route("GET, PUT, OPTIONS", {
  GET: ["read", async (context, _request, { academyId, userId }) => answer(context, await domain.getScope({ academyId, userId }, context.authority))],
  PUT: ["write", async (context, request, { academyId, userId }) => {
    const input = await body(request);
    if (!input) return invalid(context);
    return answer(context, await domain.setScope({ academyId, userId, items: input.items }, context.authority));
  }],
});
