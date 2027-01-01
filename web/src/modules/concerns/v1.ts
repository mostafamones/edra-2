import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withStaffApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, readJson, snakeKeys, type ApiErrorCode } from "@/lib/api/http";
import type { Db } from "@/lib/supabase/authority";
import { AVATAR_URL_SECONDS } from "@/modules/account/server";
import { accountName } from "@/modules/account/validation";
import { notificationPageSchema, notificationUnreadSchema } from "@/modules/notifications/validation";
import * as actions from "./actions.server";
import { concernFailureFromDatabase, type ConcernErrorCode, type ConcernFailure } from "./errors";
import { discardConcernUpload, finishConcernUpload, serveConcernMedia, startConcernUpload } from "./media.server";
import {
  concernDetailSchema, concernHistorySchema, concernInboxSchema, concernLinkKindSchema, concernLinksSchema, concernMessageSchema, concernRecordSearchKindSchema,
  concernSearchSchema, concernThreadSchema, concernUnreadSchema,
} from "./validation";

/**
 * The concern part of the bearer `/api/v1` contract (snake_case JSON), documented in
 * docs/api/concerns.openapi.yaml. Every operation runs as the token's user through the same database
 * commands as the web panel, so participation, role, lifecycle and edit-window rules stay there.
 */

const CODES: Record<ConcernErrorCode, ApiErrorCode> = {
  validation: "INVALID_REQUEST",
  forbidden: "FORBIDDEN",
  not_permitted: "NOT_PERMITTED",
  concern_not_found: "NOT_FOUND",
  conflict: "IDEMPOTENCY_CONFLICT",
  concern_settled: "CONCERN_SETTLED",
  stale: "CONCERN_STALE",
  message_not_found: "MESSAGE_NOT_FOUND",
  message_deleted: "MESSAGE_DELETED",
  edit_expired: "EDIT_EXPIRED",
  reply_unavailable: "REPLY_UNAVAILABLE",
  invalid_mention: "INVALID_MENTION",
  invalid_participant: "INVALID_PARTICIPANT",
  attachment_unavailable: "ATTACHMENT_UNAVAILABLE",
  attachment_limit: "ATTACHMENT_LIMIT",
  attachment_too_large: "ATTACHMENT_TOO_LARGE",
  unsupported_media: "UNSUPPORTED_MEDIA",
  voice_too_long: "VOICE_TOO_LONG",
  record_unavailable: "RECORD_UNAVAILABLE",
  unavailable: "INTERNAL",
};

const fail = (context: StaffApiContext, failure: ConcernFailure) =>
  apiError(context, CODES[failure.code], failure.code === "unavailable" ? undefined : { message: failure.message });

const CONCERN_AVATAR_CACHE_LIMIT = 2048;
const CONCERN_AVATAR_REUSE_MARGIN_MS = 15 * 60 * 1000;
const concernAvatarCache = new Map<string, { url: string; expiresAtMs: number }>();

/** Replaces every `…avatarPath` with a one-hour signed `…avatarUrl` (null when absent or unsignable). */
async function withAvatarUrls(db: Db, userId: string, value: unknown): Promise<unknown> {
  const paths = new Set<string>();
  const collect = (item: unknown): void => {
    if (Array.isArray(item)) item.forEach(collect);
    else if (item && typeof item === "object") for (const [key, child] of Object.entries(item)) {
      if (/avatarPath$/.test(key) && typeof child === "string") paths.add(child);
      else collect(child);
    }
  };
  collect(value);
  const urls = new Map<string, string>();
  if (paths.size) {
    const now = Date.now();
    const missing: string[] = [];
    for (const path of paths) {
      const cached = concernAvatarCache.get(`${userId}:${path}`);
      if (cached && now + CONCERN_AVATAR_REUSE_MARGIN_MS < cached.expiresAtMs) urls.set(path, cached.url);
      else missing.push(path);
    }
    if (missing.length) {
      const { data } = await db.storage.from("avatars").createSignedUrls(missing, AVATAR_URL_SECONDS).catch(() => ({ data: null }));
      const expiresAtMs = now + AVATAR_URL_SECONDS * 1000;
      for (const entry of data ?? []) {
        if (entry.path && entry.signedUrl && !entry.error) {
          urls.set(entry.path, entry.signedUrl);
          if (concernAvatarCache.size >= CONCERN_AVATAR_CACHE_LIMIT) concernAvatarCache.delete(concernAvatarCache.keys().next().value!);
          concernAvatarCache.set(`${userId}:${entry.path}`, { url: entry.signedUrl, expiresAtMs });
        }
      }
    }
  }
  const replace = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(replace);
    if (!item || typeof item !== "object") return item;
    return Object.fromEntries(Object.entries(item).map(([key, child]) => /avatarPath$/.test(key)
      ? [key.replace(/Path$/, "Url"), typeof child === "string" ? urls.get(child) ?? null : null]
      : [key, replace(child)]));
  };
  return replace(value);
}

async function ok(context: StaffApiContext, value: unknown) {
  return apiJson(context, snakeKeys(await withAvatarUrls(context.authority.db, context.authority.userId, value)));
}

/** Database command outcome → response. */
async function answer<T extends { ok: true }>(context: StaffApiContext, result: T | ConcernFailure, pick: (value: T) => unknown) {
  return result.ok ? ok(context, pick(result)) : fail(context, result);
}

/** A participant-scoped read; the database rechecks membership and participation. */
async function read(context: StaffApiContext, call: (db: Db) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>, schema: z.ZodType) {
  const { data, error } = await call(context.authority.db);
  if (error) return fail(context, concernFailureFromDatabase(error));
  return ok(context, schema.parse(data));
}

const camelKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(camelKeys);
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), camelKeys(item)]));
  }
  return value;
};

/** The JSON body in command form; path identifiers always win over anything in the body. */
async function body(request: Request, path: Record<string, string>) {
  const value = await readJson(request);
  return value && typeof value === "object" && !Array.isArray(value) ? { ...(camelKeys(value) as object), ...path } : null;
}

/** `Idempotency-Key` becomes the command's request id, so a retry returns the completed result. */
function requestId(request: Request) {
  const value = request.headers.get("idempotency-key")?.trim() ?? "";
  return z.guid().safeParse(value).success ? value : null;
}

const query = (request: Request) => Object.fromEntries(new URL(request.url).searchParams);

type Params = Record<string, string>;
type Run = (context: StaffApiContext, request: Request, params: Params) => Promise<Response>;
type Handler = (request: Request, params: Params) => Promise<Response>;

/** One route's handlers. Path ids are UUIDs; anything else is a 404 before any database call. */
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
function route<M extends Method>(methods: string, handlers: Record<M, ["read" | "write", Run]>) {
  const out = {} as Record<M, Handler>;
  for (const method of Object.keys(handlers) as M[]) {
    const [kind, run] = handlers[method];
    out[method] = (request, params) => withStaffApi(request, methods, kind, (context) => {
      if (!Object.values(params).every((value) => z.guid().safeParse(value).success)) return Promise.resolve(apiError(context, "NOT_FOUND"));
      return run(context, request, params);
    });
  }
  return { ...out, OPTIONS: (request: Request) => preflight(request, methods) };
}

const keyed = (run: (context: StaffApiContext, request: Request, params: Params, requestId: string) => Promise<Response>): Run =>
  (context, request, params) => {
    const key = requestId(request);
    return key ? run(context, request, params, key)
      : Promise.resolve(apiError(context, "INVALID_REQUEST", { message: "Send an Idempotency-Key header containing a UUID; reuse it when retrying." }));
  };

const invalid = (context: StaffApiContext) => apiError(context, "INVALID_REQUEST");
const ids = (params: Params) => ({ academyId: params.academyId, concernId: params.concernId });

const inboxQuery = z.object({
  status: z.enum(["ongoing", "settled"]).optional(),
  before_updated_at: z.iso.datetime({ offset: true }).optional(),
  before_id: z.guid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(50),
}).refine((value) => (value.before_updated_at === undefined) === (value.before_id === undefined));

/** /api/v1/academies/{academyId}/concerns */
export const concerns = route("GET, POST, OPTIONS", {
  GET: ["read", async (context, request, { academyId }) => {
    const q = inboxQuery.safeParse(query(request));
    if (!q.success) return invalid(context);
    return read(context, (db) => db.rpc("concern_inbox", {
      p_academy_id: academyId, p_status: q.data.status, p_limit: q.data.limit, p_before_updated_at: q.data.before_updated_at, p_before_id: q.data.before_id,
    }), concernInboxSchema);
  }],
  POST: ["write", async (context, request, { academyId }) => {
    const input = await body(request, { academyId });
    if (!input) return invalid(context);
    return answer(context, await actions.createConcern(input, context.authority), ({ concernId, message }) => ({ concernId, message }));
  }],
});

/**
 * /api/v1/academies/{academyId}/concerns/direct — any staff member starts (or continues) the private chat with
 * another active staff member of the academy with a text message (`start_direct_concern`). Idempotent by the
 * caller's `concern_id` and `message_id`; an existing pair chat receives the message instead of a second chat. The
 * answer names the chat and its academy.
 */
export const direct = route("POST, OPTIONS", {
  POST: ["write", async (context, request, { academyId }) => {
    const input = await body(request, { academyId });
    if (!input) return invalid(context);
    return answer(context, await actions.startDirectConcern(input, context.authority), ({ concernId, academyId: chatAcademy, message }) => ({ concernId, academyId: chatAcademy, message }));
  }],
});

export const unread = route("GET, OPTIONS", {
  GET: ["read", (context, _request, { academyId }) => read(context, (db) => db.rpc("concern_unread", { p_academy_id: academyId }), concernUnreadSchema)],
});

export const search = route("GET, OPTIONS", {
  GET: ["read", (context, request, { academyId }) => {
    const q = z.object({ q: z.string().trim().min(1).max(200) }).safeParse(query(request));
    if (!q.success) return Promise.resolve(invalid(context));
    return read(context, (db) => db.rpc("search_concerns", { p_academy_id: academyId, p_query: q.data.q }), concernSearchSchema.transform((items) => ({ items })));
  }],
});

const staffRows = z.array(z.object({
  user_id: z.string(), role: z.string(),
  profiles: z.object({ full_name: z.string().nullable(), display_name: z.string().nullable(), avatar_path: z.string().nullable() }).nullable(),
}));

/** Active staff of the academy: who can be chosen as participants. A caller not among them is refused. */
export const staff = route("GET, OPTIONS", {
  GET: ["read", async (context, _request, { academyId }) => {
    const rows: z.infer<typeof staffRows> = [];
    // Page through so the Data API row limit cannot hide part of the team.
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await context.authority.db.from("academy_memberships")
        .select("user_id, role, profiles!academy_memberships_user_id_fkey(full_name, display_name, avatar_path)")
        .eq("academy_id", academyId).is("suspended_at", null).order("user_id").range(offset, offset + 499);
      if (error) return apiError(context, "INTERNAL");
      const page = staffRows.parse(data ?? []);
      rows.push(...page);
      if (page.length < 500) break;
    }
    if (!rows.some((row) => row.user_id === context.authority.userId)) return apiError(context, "FORBIDDEN");
    return ok(context, { items: rows.map((row) => ({ userId: row.user_id, role: row.role, name: accountName(row.profiles), avatarPath: row.profiles?.avatar_path ?? null })) });
  }],
});

/** /api/v1/academies/{academyId}/concerns/{concernId} */
export const concern = route("GET, PATCH, OPTIONS", {
  GET: ["read", (context, _request, params) =>
    read(context, (db) => db.rpc("concern_detail", { p_academy_id: params.academyId, p_concern_id: params.concernId }), concernDetailSchema)],
  PATCH: ["write", keyed(async (context, request, params, key) => {
    const input = await body(request, { ...ids(params), requestId: key });
    if (!input) return invalid(context);
    return answer(context, await actions.renameConcern(input, context.authority), ({ state }) => state);
  })],
});

export const messages = route("GET, POST, OPTIONS", {
  GET: ["read", (context, request, params) => {
    const q = z.object({ before_seq: z.coerce.number().int().min(1).optional() }).safeParse(query(request));
    if (!q.success) return Promise.resolve(invalid(context));
    return read(context, (db) => db.rpc("concern_messages_page", {
      p_academy_id: params.academyId, p_concern_id: params.concernId, p_before_seq: q.data.before_seq, p_limit: 50,
    }), concernThreadSchema);
  }],
  POST: ["write", async (context, request, params) => {
    const input = await body(request, ids(params));
    if (!input) return invalid(context);
    return answer(context, await actions.sendConcernMessage({ replyToId: null, mentions: [], ...input }, context.authority), ({ message }) => message);
  }],
});

export const changes = route("GET, OPTIONS", {
  GET: ["read", (context, request, params) => {
    const q = z.object({ after_revision: z.coerce.number().int().min(0) }).safeParse(query(request));
    if (!q.success) return Promise.resolve(invalid(context));
    return read(context, (db) => db.rpc("concern_message_changes", {
      p_academy_id: params.academyId, p_concern_id: params.concernId, p_after_revision: q.data.after_revision,
    }), z.object({ messages: z.array(concernMessageSchema), hasMore: z.boolean(), cursor: z.number().int() }));
  }],
});

export const message = route("PATCH, DELETE, OPTIONS", {
  PATCH: ["write", async (context, request, params) => {
    const input = await body(request, { ...ids(params), messageId: params.messageId });
    if (!input) return invalid(context);
    return answer(context, await actions.editConcernMessage({ mentions: [], ...input }, context.authority), ({ message }) => message);
  }],
  DELETE: ["write", async (context, _request, params) =>
    answer(context, await actions.deleteConcernMessage({ ...ids(params), messageId: params.messageId }, context.authority), ({ message }) => message)],
});

export const reactions = route("POST, OPTIONS", {
  POST: ["write", async (context, request, params) => {
    const input = await body(request, { ...ids(params), messageId: params.messageId });
    if (!input) return invalid(context);
    return answer(context, await actions.setConcernReaction(input, context.authority), ({ message }) => message);
  }],
});

export const readState = route("POST, OPTIONS", {
  POST: ["write", async (context, request, params) => {
    const input = await body(request, ids(params));
    if (!input) return invalid(context);
    return answer(context, await actions.markConcernRead(input, context.authority), ({ lastReadSeq, readAt }) => ({ lastReadSeq, readAt }));
  }],
});

/** Typing is a short-lived live hint; it is not stored and needs no Idempotency-Key. */
export const typing = route("POST, OPTIONS", {
  POST: ["write", async (context, request, params) => {
    const input = z.object({ typing: z.boolean() }).safeParse(await readJson(request));
    if (!input.success) return invalid(context);
    const { error } = await context.authority.db.rpc("set_concern_typing", { p_academy_id: params.academyId, p_concern_id: params.concernId, p_typing: input.data.typing });
    return error ? fail(context, concernFailureFromDatabase(error)) : ok(context, { typing: input.data.typing });
  }],
});

export const mute = route("PUT, OPTIONS", {
  PUT: ["write", async (context, request, params) => {
    const input = await body(request, ids(params));
    if (!input) return invalid(context);
    return answer(context, await actions.setConcernMuted(input, context.authority), ({ muted }) => ({ muted }));
  }],
});

export const history = route("GET, OPTIONS", {
  GET: ["read", (context, _request, params) =>
    read(context, (db) => db.rpc("concern_history", { p_academy_id: params.academyId, p_concern_id: params.concernId }), concernHistorySchema.transform((items) => ({ items })))],
});

export const participants = route("POST, OPTIONS", {
  POST: ["write", keyed(async (context, request, params, key) => {
    const input = await body(request, { ...ids(params), requestId: key });
    if (!input) return invalid(context);
    return answer(context, await actions.addConcernParticipants(input, context.authority), ({ state }) => state);
  })],
});

export const participant = route("DELETE, OPTIONS", {
  DELETE: ["write", keyed(async (context, _request, params, key) =>
    answer(context, await actions.removeConcernParticipant({ ...ids(params), userId: params.userId, requestId: key }, context.authority), ({ state }) => state))],
});

const lifecycle = (command: (value: unknown, authority: StaffApiContext["authority"]) => Promise<actions.ConcernStateResult>) => route("POST, OPTIONS", {
  POST: ["write", keyed(async (context, request, params, key) => {
    const input = await body(request, { ...ids(params), requestId: key });
    if (!input) return invalid(context);
    return answer(context, await command(input, context.authority), ({ state }) => state);
  })],
});
export const settlement = lifecycle(actions.settleConcern);
export const reopening = lifecycle(actions.reopenConcern);

/** Owner recovery takes no body. */
export const recovery = route("POST, OPTIONS", {
  POST: ["write", keyed(async (context, _request, params, key) =>
    answer(context, await actions.recoverConcern({ ...ids(params), requestId: key }, context.authority), ({ state }) => state))],
});

const linkQuery = z.object({ kind: concernLinkKindSchema, entity_id: z.guid() });

export const links = route("GET, POST, DELETE, OPTIONS", {
  GET: ["read", (context, _request, params) =>
    read(context, (db) => db.rpc("concern_links", { p_academy_id: params.academyId, p_concern_id: params.concernId }), concernLinksSchema.transform((items) => ({ items })))],
  POST: ["write", async (context, request, params) => {
    const input = await body(request, ids(params));
    if (!input) return invalid(context);
    return answer(context, await actions.linkConcernEntity(input, context.authority), ({ links }) => ({ items: links }));
  }],
  DELETE: ["write", async (context, request, params) => {
    const q = linkQuery.safeParse(query(request));
    if (!q.success) return invalid(context);
    return answer(context, await actions.unlinkConcernEntity({ ...ids(params), kind: q.data.kind, entityId: q.data.entity_id }, context.authority), ({ links }) => ({ items: links }));
  }],
});

const candidateQuery = z.object({ kind: concernRecordSearchKindSchema, q: z.string().trim().max(200).default("") });

const candidates = (concernId: (params: Params) => string | null) => route("GET, OPTIONS", {
  GET: ["read", (context, request, params) => {
    const q = candidateQuery.safeParse(query(request));
    if (!q.success) return Promise.resolve(invalid(context));
    return read(context, (db) => db.rpc("concern_link_candidates", {
      // Null searches for a concern being created (management only); generated types omit argument nullability.
      p_academy_id: params.academyId, p_concern_id: concernId(params) as string, p_kind: q.data.kind, p_query: q.data.q,
    }), concernLinksSchema.transform((items) => ({ items })));
  }],
});

export const linkCandidates = candidates((params) => params.concernId);
export const creationLinkCandidates = candidates(() => null);

/** Reserves an upload; `upload_url` is null when an earlier attempt's bytes already arrived. */
export const attachments = route("POST, OPTIONS", {
  POST: ["write", async (context, request, params) => {
    const input = await body(request, ids(params));
    if (!input) return invalid(context);
    return answer(context, await startConcernUpload(input, context.authority), ({ url }) => ({ uploadUrl: url }));
  }],
});

export const attachment = route("GET, DELETE, OPTIONS", {
  GET: ["read", (context, request, params) =>
    serveConcernMedia(request, { ...ids(params), attachmentId: params.attachmentId }, context.authority)],
  DELETE: ["write", async (context, _request, params) =>
    answer(context, await discardConcernUpload({ ...ids(params), attachmentId: params.attachmentId }, context.authority), () => ({ discarded: true }))],
});

export const completion = route("POST, OPTIONS", {
  POST: ["write", async (context, _request, params) =>
    answer(context, await finishConcernUpload({ ...ids(params), attachmentId: params.attachmentId }, context.authority), ({ attachment }) => attachment)],
});

const notificationQuery = z.object({
  before: z.iso.datetime({ offset: true }).optional(),
  before_id: z.guid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(50),
}).refine((value) => (value.before === undefined) === (value.before_id === undefined));

/** /api/v1/academies/{academyId}/notifications: the caller's concern notifications, newest first. */
export const notifications = route("GET, OPTIONS", {
  GET: ["read", (context, request, { academyId }) => {
    const q = notificationQuery.safeParse(query(request));
    if (!q.success) return Promise.resolve(invalid(context));
    return read(context, (db) => db.rpc("notification_inbox", {
      p_academy_id: academyId, p_limit: q.data.limit, ...(q.data.before && { p_before: q.data.before, p_before_id: q.data.before_id }),
    }), notificationPageSchema);
  }],
});

export const notificationUnread = route("GET, OPTIONS", {
  GET: ["read", (context, _request, { academyId }) => read(context, (db) => db.rpc("notification_unread", { p_academy_id: academyId }), notificationUnreadSchema)],
});

/** Marks the caller's own notifications read: the listed `ids`, or all in the academy when omitted. */
export const notificationRead = route("POST, OPTIONS", {
  POST: ["write", async (context, request, { academyId }) => {
    const input = z.object({ ids: z.array(z.guid()).min(1).max(100).optional() }).strict().safeParse(await readJson(request));
    if (!input.success) return invalid(context);
    return read(context, (db) => db.rpc("mark_notifications_read", { p_academy_id: academyId, ...(input.data.ids && { p_ids: input.data.ids }) }), z.object({ marked: z.number().int() }));
  }],
});
