import "@tanstack/react-start/server-only";

import { z } from "zod";

import type { Authority, Db } from "@/lib/supabase/authority";
import { setMyReaction } from "@/modules/announcements/server";
import { reactionsSchema, studentEmojiSchema, type ReactionSummary } from "@/modules/announcements/validation";

/**
 * Student notifications, announcements, and shared academic notes domain operations for the
 * bearer `/api/v1/student/*` contract.
 */

export const INBOX_FILTERS = ["all", "unread", "notes", "announcements"] as const;
export type InboxFilter = (typeof INBOX_FILTERS)[number];

export const STUDENT_NOTIFICATION_KINDS = [
  "announcement",
  "academic_note",
  "class_reminder",
  "assignment_due",
  "exam_opening",
  "exam_closing",
  "result_published",
  "lesson_published",
] as const;

export const STUDENT_NOTIFICATION_CATEGORIES = ["classes", "assignments", "exams", "announcements", "notes"] as const;

export const TARGET_KINDS = ["session", "schedule", "assignment", "exam", "content_lesson", "result"] as const;

export const inboxTargetSchema = z.object({
  kind: z.enum(TARGET_KINDS),
  id: z.guid().nullable(),
  startsAt: z.string().nullable(),
});

export const inboxItemSchema = z.object({
  id: z.guid(),
  kind: z.enum(STUDENT_NOTIFICATION_KINDS),
  category: z.enum(STUDENT_NOTIFICATION_CATEGORIES),
  academyId: z.guid(),
  academyName: z.string(),
  title: z.string(),
  preview: z.string(),
  authorName: z.string().nullable(),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
  read: z.boolean(),
  target: inboxTargetSchema.nullable(),
});
export type StudentInboxItem = z.infer<typeof inboxItemSchema>;

export const inboxPageSchema = z.object({
  unread: z.number().int().min(0),
  items: z.array(inboxItemSchema),
  hasMore: z.boolean(),
});
export type StudentInboxPage = z.infer<typeof inboxPageSchema>;

export const linkedClassSchema = z.object({
  academyId: z.guid(),
  sessionId: z.guid().nullable(),
  scheduleId: z.guid().nullable(),
  title: z.string(),
  startsAt: z.string(),
  endsAt: z.string().nullable(),
  location: z.string().nullable(),
});

export const openedAnnouncementSchema = z.union([
  z.object({
    kind: z.literal("announcement"),
    id: z.guid(),
    academyId: z.guid(),
    state: z.literal("published"),
    title: z.string(),
    body: z.string(),
    publishedAt: z.string(),
    editedAt: z.string().nullable(),
    academy: z.object({
      name: z.string(),
      slug: z.string().nullable(),
      icon: z.string().nullable(),
      bannerArtwork: z.string().nullable(),
      bannerColor: z.string().nullable(),
    }),
    context: z.object({ level: z.string().optional(), group: z.string().optional() }).nullable(),
    author: z.object({ name: z.string().nullable() }),
    linkedClass: linkedClassSchema.nullable(),
    read: z.boolean().nullable(),
    reactions: reactionsSchema.shape.reactions,
    myReaction: reactionsSchema.shape.myReaction,
  }),
  z.object({ state: z.enum(["unavailable", "withdrawn"]) }),
]);
export type OpenedStudentAnnouncement = z.infer<typeof openedAnnouncementSchema>;

export const markAllReadSchema = z.object({
  markedAnnouncements: z.number().int().min(0),
  markedNotifications: z.number().int().min(0),
  markedAcademicNotes: z.number().int().min(0).default(0),
  unread: z.number().int().min(0),
});

export const pushDeviceRegistrationSchema = z.object({
  id: z.guid(),
  platform: z.enum(["ios", "android"]),
  provider: z.enum(["apns", "fcm", "expo"]),
  registeredAt: z.string(),
});

export type StudentNotificationsError =
  | "validation"
  | "unauthenticated"
  | "not_found"
  | "withdrawn"
  | "unavailable";

export type StudentNotificationsResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: StudentNotificationsError };

type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };
const rpc = (db: Db, name: string, args: Record<string, unknown>) =>
  (db.rpc as unknown as (n: string, a: Record<string, unknown>) => PromiseLike<RpcResult>)(name, args);

function mapError(error: { code?: string; message?: string }): StudentNotificationsError {
  if (error.code === "EDRA_SESSION_INACTIVE" || error.message === "student_unavailable") return "unauthenticated";
  if (error.message === "validation") return "validation";
  if (error.message === "not_found") return "not_found";
  if (error.message === "withdrawn") return "withdrawn";
  return "unavailable";
}

export async function listStudentInbox(
  authority: Authority,
  input: {
    academyId: string | null;
    filter: InboxFilter;
    before: string | null;
    beforeId: string | null;
    limit: number;
  },
): Promise<StudentNotificationsResult<StudentInboxPage>> {
  try {
    const { data, error } = await rpc(authority.db, "list_my_student_inbox", {
      p_academy_id: input.academyId,
      p_filter: input.filter,
      p_before: input.before,
      p_before_id: input.beforeId,
      p_limit: input.limit,
    });
    if (error) return { ok: false, code: mapError(error) };
    const parsed = inboxPageSchema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, code: "unavailable" };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

export async function readStudentInboxUnread(
  authority: Authority,
  academyId: string | null = null,
): Promise<StudentNotificationsResult<number>> {
  try {
    const { data, error } = await rpc(authority.db, "student_inbox_unread", {
      p_academy_id: academyId,
    });
    if (error) return { ok: false, code: mapError(error) };
    const parsed = z.number().int().min(0).safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, code: "unavailable" };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

export async function markStudentNotificationRead(
  authority: Authority,
  academyId: string,
  id: string,
): Promise<StudentNotificationsResult<{ read: boolean }>> {
  try {
    const { data, error } = await rpc(authority.db, "mark_my_student_notification_read", {
      p_academy_id: academyId,
      p_id: id,
    });
    if (error) return { ok: false, code: mapError(error) };
    const parsed = z.boolean().safeParse(data);
    return parsed.success ? { ok: true, data: { read: parsed.data } } : { ok: false, code: "unavailable" };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

export async function markStudentInboxRead(
  authority: Authority,
  academyId: string | null,
): Promise<StudentNotificationsResult<z.infer<typeof markAllReadSchema>>> {
  try {
    const { data, error } = await rpc(authority.db, "mark_my_student_inbox_read", {
      p_academy_id: academyId,
    });
    if (error) return { ok: false, code: mapError(error) };
    const parsed = markAllReadSchema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, code: "unavailable" };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

export async function openStudentAnnouncement(
  authority: Authority,
  academyId: string,
  id: string,
): Promise<StudentNotificationsResult<OpenedStudentAnnouncement>> {
  try {
    const { data, error } = await rpc(authority.db, "open_my_student_announcement", {
      p_academy_id: academyId,
      p_id: id,
    });
    if (error) return { ok: false, code: mapError(error) };
    const parsed = openedAnnouncementSchema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, code: "unavailable" };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

/**
 * Sets or clears the signed-in student's reaction on a published announcement.
 * Enforces the 6 curated student reactions and never returns reactor identities.
 */
export async function reactStudentAnnouncement(
  authority: Authority,
  academyId: string,
  id: string,
  emoji: string | null,
): Promise<StudentNotificationsResult<ReactionSummary>> {
  if (emoji !== null && !studentEmojiSchema.safeParse(emoji).success) {
    return { ok: false, code: "validation" };
  }
  const result = await setMyReaction({ academyId, id, emoji }, authority);
  if (result.ok) {
    return {
      ok: true,
      data: {
        reactions: result.data.reactions.filter((entry) => entry.count > 0),
        myReaction: result.data.myReaction,
      },
    };
  }
  if (result.code === "validation") return { ok: false, code: "validation" };
  if (result.code === "not_found") return { ok: false, code: "not_found" };
  if (result.code === "withdrawn") return { ok: false, code: "withdrawn" };
  if (result.code === "student_unavailable" || result.code === "forbidden") return { ok: false, code: "unauthenticated" };
  return { ok: false, code: "unavailable" };
}

export async function registerStudentPushDevice(
  authority: Authority,
  input: { platform: "ios" | "android"; provider: "apns" | "fcm" | "expo"; token: string; deviceId: string },
): Promise<StudentNotificationsResult<z.infer<typeof pushDeviceRegistrationSchema>>> {
  try {
    const { data, error } = await rpc(authority.db, "register_student_push_device", {
      p_platform: input.platform,
      p_provider: input.provider,
      p_token: input.token,
      p_device_id: input.deviceId,
    });
    if (error) return { ok: false, code: mapError(error) };
    const parsed = pushDeviceRegistrationSchema.safeParse(data);
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, code: "unavailable" };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

export async function unregisterStudentPushDevice(
  authority: Authority,
  deviceId: string,
): Promise<StudentNotificationsResult<{ removed: boolean }>> {
  try {
    const { data, error } = await rpc(authority.db, "unregister_student_push_device", {
      p_device_id: deviceId,
    });
    if (error) return { ok: false, code: mapError(error) };
    return { ok: true, data: { removed: Boolean(data) } };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}
