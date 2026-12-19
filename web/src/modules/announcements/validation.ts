import { z } from "zod";

import { recordLinkSchema } from "@/components/shared/records/model";

/** Limits the database enforces. */
export const ANNOUNCEMENT_TITLE_MAX = 150;
export const ANNOUNCEMENT_BODY_MAX = 5000;
export const ANNOUNCEMENT_TARGETS_MAX = 100;

/** Common quick reactions; any single emoji is accepted for web/staff. */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;

/** Approved curated reaction set for the student app, in display order. */
export const STUDENT_REACTIONS = ["👍", "❤️", "👏", "🔥", "🙏", "🎉"] as const;
export type StudentReaction = (typeof STUDENT_REACTIONS)[number];
export const studentEmojiSchema = z.enum(STUDENT_REACTIONS);

/** One emoji (including flags and keycaps), never arbitrary text. */
export const emojiSchema = z.string().min(1).max(16)
  .regex(/^[^\s\p{Cc}]+$/u).regex(/\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u);

export const TARGET_KINDS = ["academy", "level", "group", "session", "class", "assignment", "exam", "student", "staff"] as const;
export type TargetKind = (typeof TARGET_KINDS)[number];
export const DELIVERIES = ["students", "parents", "both"] as const;
export type Delivery = (typeof DELIVERIES)[number];
export type Mode = "students" | "staff";

const guid = z.guid();
export const targetSchema = z.object({
  kind: z.enum(TARGET_KINDS),
  /** Level id (text) for grades, a UUID for other records, absent for the academy and staff. */
  id: z.string().max(40).nullish(),
  label: z.string().max(300).optional(),
}).refine((value) => ["academy", "staff"].includes(value.kind) ? !value.id
  : value.kind === "level" ? Boolean(value.id) : guid.safeParse(value.id).success);
export type Target = z.infer<typeof targetSchema>;

/** Academy records an announcement can reference: at most one. */
export const ANNOUNCEMENT_RECORD_KINDS = ["session", "schedule", "assignment", "exam", "content_lesson"] as const;
export const ANNOUNCEMENT_RECORDS_MAX = 1;
/** Records that can hold an announcement until students can see them ("On publish"). */
export const PUBLISH_ON_KINDS = ["assignment", "exam", "content_lesson"] as const;
export const recordRefSchema = z.object({ kind: z.enum(ANNOUNCEMENT_RECORD_KINDS), id: guid });
export type AnnouncementRecordRef = z.infer<typeof recordRefSchema>;
export const publishOnSchema = z.object({ kind: z.enum(PUBLISH_ON_KINDS), id: guid });
export type PublishOn = z.infer<typeof publishOnSchema>;

const modeShape = (value: { mode: Mode; delivery: Delivery | null; targets: Target[] }) => value.mode === "staff"
  ? value.targets.every((target) => target.kind === "staff")
  : value.delivery !== null && value.targets.every((target) => target.kind !== "staff");

export const announcementInputSchema = z.object({
  title: z.string().trim().min(1).max(ANNOUNCEMENT_TITLE_MAX),
  body: z.string().max(ANNOUNCEMENT_BODY_MAX).refine((value) => value.trim().length > 0),
  mode: z.enum(["students", "staff"]),
  delivery: z.enum(DELIVERIES).nullable(),
  targets: z.array(targetSchema).min(1).max(ANNOUNCEMENT_TARGETS_MAX),
  records: z.array(recordRefSchema).max(ANNOUNCEMENT_RECORDS_MAX).default([]),
  publishOn: publishOnSchema.nullable().default(null),
}).refine(modeShape)
  .refine((value) => new Set(value.records.map((record) => `${record.kind}:${record.id.toLowerCase()}`)).size === value.records.length)
  .refine((value) => !value.publishOn || (value.mode === "students"
    && value.records.some((record) => record.kind === value.publishOn!.kind && record.id.toLowerCase() === value.publishOn!.id.toLowerCase())));
export type AnnouncementInput = z.infer<typeof announcementInputSchema>;

export const audienceInputSchema = z.object({
  mode: z.enum(["students", "staff"]),
  delivery: z.enum(DELIVERIES).nullable(),
  targets: z.array(targetSchema).min(1).max(ANNOUNCEMENT_TARGETS_MAX),
}).refine(modeShape);
export type AudienceInput = z.infer<typeof audienceInputSchema>;

export const STATES = ["draft", "scheduled", "failed", "published", "withdrawn"] as const;
export type AnnouncementState = (typeof STATES)[number];

export const reactionsSchema = z.object({
  reactions: z.array(z.object({ emoji: z.string(), count: z.number().int() })),
  myReaction: z.string().nullable(),
});
export type ReactionSummary = z.infer<typeof reactionsSchema>;

/** What students and parents see of a referenced record: the label stored when the announcement was saved. */
export const noteRecordSchema = z.object({ kind: z.enum(ANNOUNCEMENT_RECORD_KINDS), id: z.string(), label: z.string() });
export type NoteRecord = z.infer<typeof noteRecordSchema>;

const counts = z.object({ students: z.number().int(), parents: z.number().int(), staff: z.number().int() });

/** The staff projection of one announcement. */
export const staffAnnouncementSchema = z.object({
  id: z.string(), state: z.enum(STATES), mode: z.enum(["students", "staff"]), delivery: z.enum(DELIVERIES).nullable(),
  title: z.string(), body: z.string(), version: z.number().int(), revision: z.number().int(),
  author: z.object({ id: z.string(), name: z.string().nullable(), avatarPath: z.string().nullable() }),
  createdAt: z.string(), updatedAt: z.string(), scheduledFor: z.string().nullable(), publishedAt: z.string().nullable(),
  editedAt: z.string().nullable(), editedBy: z.string().nullable(), withdrawnAt: z.string().nullable(), withdrawnBy: z.string().nullable(),
  failure: z.string().nullable(), failedAt: z.string().nullable(),
  targets: z.array(z.object({ kind: z.enum(TARGET_KINDS), id: z.string().nullable(), label: z.string() })),
  records: z.array(recordLinkSchema),
  publishOn: z.object({ kind: z.enum(PUBLISH_ON_KINDS), id: z.string() }).nullable(),
  manages: z.boolean(),
  recipients: counts.extend({ read: counts.nullable() }).nullable(),
  received: z.boolean(),
  canSeeReactors: z.boolean(),
  revisions: z.array(z.object({ revision: z.number().int(), title: z.string(), body: z.string(), replacedAt: z.string(), replacedBy: z.string().nullable() })),
  actions: z.object({ edit: z.boolean(), delete: z.boolean(), cancelSchedule: z.boolean(), correct: z.boolean(), withdraw: z.boolean(), react: z.boolean() }),
}).extend(reactionsSchema.shape);
export type StaffAnnouncement = z.infer<typeof staffAnnouncementSchema>;

/** A list card: the full staff projection with the audience summary, unread state (received box) and keyset value. */
export const listItemSchema = staffAnnouncementSchema.extend({
  audience: z.string().nullable(), unread: z.boolean().nullable(), sortAt: z.string(),
});
export type AnnouncementListItem = z.infer<typeof listItemSchema>;
export const listPageSchema = z.object({ items: z.array(listItemSchema) });
export type AnnouncementListPage = z.infer<typeof listPageSchema>;
export const BOXES = ["sent", "drafts", "received"] as const;
export type Box = (typeof BOXES)[number];

export const staffContextSchema = z.object({
  role: z.string(), yearId: z.string().nullable(), manager: z.boolean(), canPublish: z.boolean(),
  scope: z.array(z.object({ kind: z.enum(["level", "group"]), id: z.string(), label: z.string() })),
});
export type StaffContext = z.infer<typeof staffContextSchema>;

export const audienceOptionSchema = z.object({ kind: z.enum(TARGET_KINDS), id: z.string(), label: z.string(), detail: z.string().nullable() });
export type AudienceOption = z.infer<typeof audienceOptionSchema>;
export const audienceCountsSchema = counts;
export type AudienceCounts = z.infer<typeof audienceCountsSchema>;

export const reactorSchema = z.object({ kind: z.enum(["student", "parent", "staff"]), emoji: z.string(), reactedAt: z.string(), name: z.string().nullable() });
export type Reactor = z.infer<typeof reactorSchema>;

const scopeItem = z.object({ kind: z.enum(["level", "group"]), id: z.string(), label: z.string() });
export const scopeSchema = z.object({
  yearId: z.string().nullable(),
  items: z.array(scopeItem),
  levels: z.array(z.object({ id: z.string(), label: z.string() })),
  groups: z.array(z.object({ id: z.string(), label: z.string(), levelId: z.string() })),
});
export type AnnouncementScope = z.infer<typeof scopeSchema>;
export const scopeInputSchema = z.array(z.object({ kind: z.enum(["level", "group"]), id: z.string().min(1).max(40) })).max(200);

/** What a student or parent sees: no audience and no other recipients. */
export const noteSchema = z.object({
  id: z.string(), state: z.literal("published"), title: z.string(), body: z.string(), publishedAt: z.string(), editedAt: z.string().nullable(),
  academy: z.object({ name: z.string(), slug: z.string().nullable(), icon: z.string().nullable(), bannerArtwork: z.string().nullable(), bannerColor: z.string().nullable() }),
  context: z.object({ level: z.string().optional(), group: z.string().optional() }).nullable(),
  author: z.object({ name: z.string().nullable(), avatarPath: z.string().nullable() }),
  records: z.array(noteRecordSchema),
  read: z.boolean().nullable(),
}).extend(reactionsSchema.shape);
export type AnnouncementNote = z.infer<typeof noteSchema>;
export const openedSchema = z.union([noteSchema, z.object({ state: z.enum(["unavailable", "withdrawn"]) })]);
export type OpenedNote = z.infer<typeof openedSchema>;

export const noteItemSchema = z.object({
  id: z.string(), title: z.string(), preview: z.string(), publishedAt: z.string(), editedAt: z.string().nullable(),
  authorName: z.string().nullable(), read: z.boolean().nullable(), records: z.array(noteRecordSchema),
});
export type NoteItem = z.infer<typeof noteItemSchema>;
export const notePageSchema = z.object({ items: z.array(noteItemSchema), unread: z.number().int().optional() });
export type NotePage = z.infer<typeof notePageSchema>;

export const cursorSchema = z.object({ before: z.iso.datetime({ offset: true }), beforeId: z.guid() }).nullable();
export type Cursor = z.infer<typeof cursorSchema>;

/** The keyset cursor after the last item of a page, or null when the page was not full. */
export function nextCursor(items: { id: string; sortAt?: string; publishedAt?: string | null }[], size: number): Cursor {
  const last = items.at(-1);
  const at = last?.sortAt ?? last?.publishedAt;
  return items.length < size || !last || !at ? null : { before: at, beforeId: last.id };
}
