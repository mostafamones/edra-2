import "@tanstack/react-start/server-only";

import { z } from "zod";

import { afterResponse } from "@/lib/server/after-response";
import { cookieAuthority, type Authority, type Db } from "@/lib/supabase/authority";
import { createClient } from "@/lib/supabase/server";
import { recordLinkSchema } from "@/components/shared/records/model";

import { announcementFailure, failureFromDatabase, type AnnouncementResult } from "./errors";
import {
  announcementInputSchema, audienceCountsSchema, audienceInputSchema, audienceOptionSchema, BOXES, cursorSchema, emojiSchema, listPageSchema,
  notePageSchema, openedSchema, reactionsSchema, reactorSchema, scopeInputSchema, scopeSchema, staffAnnouncementSchema, staffContextSchema,
  TARGET_KINDS, type AnnouncementInput,
} from "./validation";

/**
 * Announcement domain operations. Every staff operation runs as the caller (cookie session, or a bearer authority
 * from the v1 API) through database functions that recheck active membership, role, authorship, instructor scope,
 * tenant and year; nothing here decides permissions on its own. Student operations act as the signed-in student;
 * parent operations use the private report secret and never log it.
 */

type Rpc = { data: unknown; error: { code?: string; message?: string } | null };
const guid = z.guid();

async function caller(authority?: Authority | null): Promise<Authority | null> {
  return authority === undefined ? cookieAuthority() : authority;
}

async function call<T>(authority: Authority | null | undefined, run: (db: Db) => PromiseLike<Rpc>, schema: z.ZodType<T>): Promise<AnnouncementResult<T>> {
  const actor = await caller(authority);
  if (!actor) return announcementFailure("forbidden");
  try {
    const { data, error } = await run(actor.db);
    if (error) return failureFromDatabase(error);
    const parsed = schema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data } : announcementFailure("unavailable");
  } catch {
    return announcementFailure("unavailable");
  }
}

const rpc = (db: Db, name: string, args: Record<string, unknown>) => (db.rpc as unknown as (name: string, args: Record<string, unknown>) => PromiseLike<Rpc>)(name, args);

/** Composer input as the database expects it: targets and records as { kind, id }. */
const dbInput = (input: AnnouncementInput | z.infer<typeof audienceInputSchema>) => ({
  mode: input.mode, delivery: input.mode === "staff" ? null : input.delivery,
  targets: input.targets.map((target) => ({ kind: target.kind, id: target.id ?? null })),
  ...("records" in input ? { records: input.records, publishOn: input.publishOn } : {}),
});

const academyInput = z.object({ academyId: guid });
const idInput = academyInput.extend({ id: guid });
const versioned = idInput.extend({ expectedVersion: z.number().int().min(1) });

export async function getStaffContext(value: unknown, authority?: Authority | null) {
  const input = academyInput.safeParse(value);
  if (!input.success) return announcementFailure("validation");
  return call(authority, (db) => rpc(db, "announcement_staff_context", { p_academy_id: input.data.academyId }), staffContextSchema);
}

const listInput = academyInput.extend({
  box: z.enum(BOXES), status: z.enum(["published", "withdrawn", "draft", "scheduled", "failed"]).nullable().default(null),
  cursor: cursorSchema.default(null), limit: z.number().int().min(1).max(50).default(25),
  query: z.string().max(100).default(""),
});
export async function listAnnouncements(value: unknown, authority?: Authority | null) {
  const input = listInput.safeParse(value);
  if (!input.success) return announcementFailure("validation");
  const { academyId, box, status, cursor, limit, query } = input.data;
  return call(authority, (db) => rpc(db, "list_announcements", {
    p_academy_id: academyId, p_box: box, p_status: status, p_before: cursor?.before ?? null, p_before_id: cursor?.beforeId ?? null, p_limit: limit,
    p_query: query.trim() || null,
  }), listPageSchema);
}

export async function getAnnouncement(value: unknown, authority?: Authority | null) {
  const input = idInput.safeParse(value);
  if (!input.success) return announcementFailure("not_found");
  return call(authority, (db) => rpc(db, "get_announcement", { p_academy_id: input.data.academyId, p_id: input.data.id }), staffAnnouncementSchema);
}

const searchInput = academyInput.extend({ query: z.string().max(100).default(""), kind: z.enum(TARGET_KINDS).nullable().default(null) });
export async function searchAudience(value: unknown, authority?: Authority | null) {
  const input = searchInput.safeParse(value);
  if (!input.success || input.data.kind === "academy" || input.data.kind === "staff") return announcementFailure("validation");
  return call(authority, (db) => rpc(db, "search_announcement_audience", {
    p_academy_id: input.data.academyId, p_query: input.data.query.trim(), p_kind: input.data.kind,
  }), z.array(audienceOptionSchema.extend({ detail: z.string().nullish().transform((detail) => detail ?? null) })));
}

const previewInput = academyInput.extend({ audience: audienceInputSchema });
export async function previewAudience(value: unknown, authority?: Authority | null) {
  const input = previewInput.safeParse(value);
  if (!input.success) return announcementFailure("validation");
  return call(authority, (db) => rpc(db, "preview_announcement_audience", { p_academy_id: input.data.academyId, p_input: dbInput(input.data.audience) }), audienceCountsSchema);
}

const saveInput = academyInput.extend({
  id: guid,
  /** Null creates (the id is the create identity: a retry returns the stored row); otherwise the version being edited. */
  expectedVersion: z.number().int().min(1).nullable(),
  input: announcementInputSchema,
  action: z.enum(["draft", "schedule", "publish"]),
  scheduledFor: z.iso.datetime({ offset: true }).nullable().default(null),
}).refine((value) => (value.action === "schedule") === (value.scheduledFor !== null));
export async function saveAnnouncement(value: unknown, authority?: Authority | null) {
  const input = saveInput.safeParse(value);
  if (!input.success) return announcementFailure("validation");
  const { academyId, id, expectedVersion, action, scheduledFor } = input.data;
  const result = await call(authority, (db) => rpc(db, "save_announcement", {
    p_academy_id: academyId, p_id: id, p_expected_version: expectedVersion,
    p_input: { title: input.data.input.title, body: input.data.input.body, ...dbInput(input.data.input) },
    p_action: action, p_scheduled_for: scheduledFor,
  }), staffAnnouncementSchema);
  if (result.ok && action === "publish") {
    afterResponse(() => import("@/modules/notifications/student-dispatch.server").then((m) => m.runStudentNotificationDispatch()));
  }
  return result;
}

export async function cancelSchedule(value: unknown, authority?: Authority | null) {
  const input = versioned.safeParse(value);
  if (!input.success) return announcementFailure("validation");
  return call(authority, (db) => rpc(db, "cancel_announcement_schedule", {
    p_academy_id: input.data.academyId, p_id: input.data.id, p_expected_version: input.data.expectedVersion,
  }), staffAnnouncementSchema);
}

export async function deleteAnnouncement(value: unknown, authority?: Authority | null) {
  const input = versioned.safeParse(value);
  if (!input.success) return announcementFailure("validation");
  return call(authority, (db) => rpc(db, "delete_announcement", {
    p_academy_id: input.data.academyId, p_id: input.data.id, p_expected_version: input.data.expectedVersion,
  }), z.unknown().transform(() => ({ deleted: true as const })));
}

const correctInput = versioned.extend({
  title: announcementInputSchema.shape.title, body: announcementInputSchema.shape.body,
});
export async function correctAnnouncement(value: unknown, authority?: Authority | null) {
  const input = correctInput.safeParse(value);
  if (!input.success) return announcementFailure("validation");
  return call(authority, (db) => rpc(db, "correct_announcement", {
    p_academy_id: input.data.academyId, p_id: input.data.id, p_expected_version: input.data.expectedVersion,
    p_title: input.data.title, p_body: input.data.body,
  }), staffAnnouncementSchema);
}

export async function withdrawAnnouncement(value: unknown, authority?: Authority | null) {
  const input = versioned.safeParse(value);
  if (!input.success) return announcementFailure("validation");
  return call(authority, (db) => rpc(db, "withdraw_announcement", {
    p_academy_id: input.data.academyId, p_id: input.data.id, p_expected_version: input.data.expectedVersion,
  }), staffAnnouncementSchema);
}

export async function listReactors(value: unknown, authority?: Authority | null) {
  const input = idInput.safeParse(value);
  if (!input.success) return announcementFailure("not_found");
  return call(authority, (db) => rpc(db, "list_announcement_reactors", { p_academy_id: input.data.academyId, p_id: input.data.id }), z.array(reactorSchema));
}

export async function markRead(value: unknown, authority?: Authority | null) {
  const input = idInput.safeParse(value);
  if (!input.success) return announcementFailure("not_found");
  return call(authority, (db) => rpc(db, "mark_announcement_read", { p_academy_id: input.data.academyId, p_id: input.data.id }),
    z.unknown().transform(() => ({ read: true as const })));
}

const reactInput = idInput.extend({ emoji: emojiSchema.nullable() });
export async function setReaction(value: unknown, authority?: Authority | null) {
  const input = reactInput.safeParse(value);
  if (!input.success) return announcementFailure("validation");
  return call(authority, (db) => rpc(db, "set_announcement_reaction", {
    p_academy_id: input.data.academyId, p_id: input.data.id, p_emoji: input.data.emoji,
  }), reactionsSchema);
}

export async function unreadCount(value: unknown, authority?: Authority | null) {
  const input = academyInput.safeParse(value);
  if (!input.success) return announcementFailure("validation");
  return call(authority, (db) => rpc(db, "announcement_unread", { p_academy_id: input.data.academyId }), z.number().int());
}

const scopeTarget = academyInput.extend({ userId: guid });
export async function getScope(value: unknown, authority?: Authority | null) {
  const input = scopeTarget.safeParse(value);
  if (!input.success) return announcementFailure("validation");
  return call(authority, (db) => rpc(db, "get_announcement_scope", { p_academy_id: input.data.academyId, p_user_id: input.data.userId }), scopeSchema);
}

export async function setScope(value: unknown, authority?: Authority | null) {
  const input = scopeTarget.extend({ items: scopeInputSchema }).safeParse(value);
  if (!input.success) return announcementFailure("validation");
  return call(authority, (db) => rpc(db, "set_announcement_scope", {
    p_academy_id: input.data.academyId, p_user_id: input.data.userId, p_items: input.data.items,
  }), scopeSchema);
}

// ---------------------------------------------------------------------------------------------------------------
// Students: the signed-in student's own current record in one connected academy.

const studentList = academyInput.extend({ cursor: cursorSchema.default(null), limit: z.number().int().min(1).max(50).default(20) });
/** `authority`: a verified bearer caller (native API); the cookie session when omitted. */
export async function listMyAnnouncements(value: unknown, authority?: Authority) {
  const input = studentList.safeParse(value);
  if (!input.success) return announcementFailure("validation");
  return call(authority, (db) => rpc(db, "list_my_announcements", {
    p_academy_id: input.data.academyId, p_before: input.data.cursor?.before ?? null, p_before_id: input.data.cursor?.beforeId ?? null, p_limit: input.data.limit,
  }), notePageSchema);
}

export async function openMyAnnouncement(value: unknown, authority?: Authority) {
  const input = idInput.safeParse(value);
  if (!input.success) return { ok: true as const, data: { state: "unavailable" as const } };
  return call(authority, (db) => rpc(db, "open_my_announcement", { p_academy_id: input.data.academyId, p_id: input.data.id }), openedSchema);
}

export async function setMyReaction(value: unknown, authority?: Authority) {
  const input = reactInput.safeParse(value);
  if (!input.success) return announcementFailure("validation");
  return call(authority, (db) => rpc(db, "set_my_announcement_reaction", {
    p_academy_id: input.data.academyId, p_id: input.data.id, p_emoji: input.data.emoji,
  }), reactionsSchema);
}

// ---------------------------------------------------------------------------------------------------------------
// Parents: the report secret resolves the record on every request. Null from the database means the link no longer
// opens a report; the page then shows its generic unavailable state. Nothing here logs.

const token = z.string().regex(/^([A-Za-z0-9]{12}|[A-Za-z0-9_-]{43})$/);
async function anonymous<T>(run: (db: Db) => PromiseLike<Rpc>, schema: z.ZodType<T>): Promise<AnnouncementResult<T>> {
  try {
    const { data, error } = await run((await createClient()) as unknown as Db);
    if (error) return failureFromDatabase(error);
    if (data === null) return announcementFailure("not_found");
    const parsed = schema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data } : announcementFailure("unavailable");
  } catch {
    return announcementFailure("unavailable");
  }
}

const parentList = z.object({ token, cursor: cursorSchema.default(null), limit: z.number().int().min(1).max(20).default(5) });
export async function listParentAnnouncements(value: unknown) {
  const input = parentList.safeParse(value);
  if (!input.success) return announcementFailure("not_found");
  return anonymous((db) => rpc(db, "list_parent_announcements", {
    p_token: input.data.token, p_before: input.data.cursor?.before ?? null, p_before_id: input.data.cursor?.beforeId ?? null, p_limit: input.data.limit,
  }), notePageSchema);
}

export async function openParentAnnouncement(value: unknown) {
  const input = z.object({ token, id: guid }).safeParse(value);
  if (!input.success) return announcementFailure("not_found");
  return anonymous((db) => rpc(db, "open_parent_announcement", { p_token: input.data.token, p_id: input.data.id }), openedSchema);
}

export async function setParentReaction(value: unknown) {
  const input = z.object({ token, id: guid, emoji: emojiSchema.nullable() }).safeParse(value);
  if (!input.success) return announcementFailure("validation");
  return anonymous((db) => rpc(db, "set_parent_announcement_reaction", { p_token: input.data.token, p_id: input.data.id, p_emoji: input.data.emoji }), reactionsSchema);
}

// Staff preview of a parent report: read-only, never marks read and cannot react.
const previewTarget = academyInput.extend({ recordId: guid });
export async function listPreviewAnnouncements(value: unknown) {
  const input = previewTarget.extend({ cursor: cursorSchema.default(null), limit: z.number().int().min(1).max(20).default(5) }).safeParse(value);
  if (!input.success) return announcementFailure("not_found");
  return call(undefined, (db) => rpc(db, "list_staff_parent_announcements", {
    p_academy_id: input.data.academyId, p_record_id: input.data.recordId, p_before: input.data.cursor?.before ?? null,
    p_before_id: input.data.cursor?.beforeId ?? null, p_limit: input.data.limit,
  }), notePageSchema);
}

export async function openPreviewAnnouncement(value: unknown) {
  const input = previewTarget.extend({ id: guid }).safeParse(value);
  if (!input.success) return announcementFailure("not_found");
  return call(undefined, (db) => rpc(db, "get_staff_parent_announcement", {
    p_academy_id: input.data.academyId, p_record_id: input.data.recordId, p_id: input.data.id,
  }), openedSchema);
}

const prefillInput = academyInput.extend({
  sessionId: guid.nullable().default(null), scheduleId: guid.nullable().default(null),
  date: z.iso.date().nullable().default(null), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().default(null),
});
const prefillSchema = z.object({
  target: z.object({ kind: z.enum(["session", "class", "group", "level"]), id: z.string(), label: z.string() }),
  records: z.array(recordLinkSchema),
}).nullable();
/** The session or schedule as a record, and its audience, for a composer opened from it, or null. */
export async function classPrefill(value: unknown, authority?: Authority | null) {
  const input = prefillInput.safeParse(value);
  if (!input.success) return { ok: true as const, data: null };
  const { academyId, sessionId, scheduleId, date, time } = input.data;
  return call(authority, (db) => rpc(db, "announcement_class_prefill", {
    p_academy_id: academyId, p_session_id: sessionId, p_schedule_id: scheduleId, p_date: date, p_time: time,
  }), prefillSchema);
}

const recordSearchInput = academyInput.extend({ query: z.string().max(100).default(""), offset: z.number().int().min(0).max(10_000).default(0) });
const recordPageSchema = z.object({ items: z.array(recordLinkSchema), hasMore: z.boolean() });
/** Records the caller can attach: this academy's open-year sessions, schedules and assessments and its lessons. */
export async function searchRecords(value: unknown, authority?: Authority | null) {
  const input = recordSearchInput.safeParse(value);
  if (!input.success) return announcementFailure("validation");
  return call(authority, (db) => rpc(db, "announcement_record_search", {
    p_academy_id: input.data.academyId, p_query: input.data.query.trim(), p_offset: input.data.offset,
  }), recordPageSchema);
}
