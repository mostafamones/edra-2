import { z } from "zod";
import { REDEMPTION_PATTERN, normalizeCoupon } from "../coupons/types";
import { lessonProgressSchema } from "../progress/types";

export const accessSchema = z.object({ status: z.enum(["locked", "active", "expired", "revoked"]), expiresAt: z.string().nullable(), grantId: z.guid().nullable() });
export type LearningAccess = z.infer<typeof accessSchema>;
export const accessLabels = { locked: "Locked", active: "Available", expired: "Expired", revoked: "Revoked" };
export const ACCESS_PAGE_SIZE = 10;
/** The status the staff access list shows: suspension, then connection, then the access state. */
export const accessFilterSchema = z.enum(["active", "locked", "expired", "revoked", "not_connected", "suspended"]);
export type AccessFilter = z.infer<typeof accessFilterSchema>;
export const accessFilterLabels: Record<AccessFilter, string> = { ...accessLabels, not_connected: "Not connected", suspended: "Suspended" };
export const lessonInput = z.object({ academyId: z.guid(), lessonId: z.guid() });
export const requestInput = lessonInput.extend({ requestId: z.guid() });
export const staffGrantInput = requestInput.extend({ recordId: z.guid(), expectedGrantId: z.guid().nullable(), expectedRevision: z.number().int().positive(), extensionHours: z.number().int().min(1).max(2147483647).optional() });
export const grantReceiptSchema = z.object({ grantId: z.guid(), issuedAt: z.string(), expiresAt: z.string(), previousExpiry: z.string().nullable() });
export const workspaceSchema = z.object({
  records: z.array(z.object({ id: z.guid(), name: z.string(), phone: z.string(), connected: z.boolean(), suspended: z.boolean(), access: accessSchema })),
  recordsHasMore: z.boolean(),
  defaultDays: z.number().int().positive(), publishedRevision: z.number().int().nonnegative(), canIssue: z.boolean(), manager: z.boolean(),
});
export type AccessWorkspace = z.infer<typeof workspaceSchema>;
export type AccessRecord = AccessWorkspace["records"][number];
export const historySchema = z.array(z.object({ id: z.guid(), kind: z.string(), issuedAt: z.string(), startsAt: z.string(), expiresAt: z.string(), previousExpiry: z.string().nullable(), actorId: z.guid(), revokedAt: z.string().nullable(), reason: z.string().nullable() }));
export type AccessHistory = z.infer<typeof historySchema>;
/** What a lesson contains by kind, with the caller's completion (documents are not tracked). */
/** Ancestor sections of a lesson, root first; only ancestors of lessons the caller may see. */
const pathSchema = z.array(z.object({ id: z.guid(), name: z.string() }));
/** The required-order blocker: an earlier lesson the caller can see, or {} when it is not theirs to see. */
const blockerSchema = z.union([z.object({ lessonId: z.guid(), title: z.string() }), z.object({}).strict()]).nullable().default(null);
export type LessonBlocker = z.infer<typeof blockerSchema>;
/** Artwork candidates, the lesson's own first, then its sections nearest first; the first known one is shown. */
const artworksSchema = z.array(z.object({ artwork: z.string(), color: z.string().nullable() })).optional();
const curriculumLessonSchema = z.union([
  z.object({ id: z.guid(), title: z.string(), path: pathSchema, artworks: artworksSchema, publishedAt: z.string(), access: accessSchema, progress: lessonProgressSchema.optional(), blocker: blockerSchema, upcoming: z.null() }),
  // Upcoming first publications carry public metadata only.
  z.object({ id: z.guid(), title: z.string(), path: pathSchema, artworks: artworksSchema, upcoming: z.object({ scheduledFor: z.string() }) }),
]);
/** A lesson to open the tree at; `expand` is its ancestor path, empty when the lesson is on another page. */
const anchorSchema = { at: z.string(), expand: z.array(z.guid()) };
export const curriculumSchema = z.object({ lessons: z.array(curriculumLessonSchema), total: z.number().int().nonnegative(), hasMore: z.boolean(),
  resume: z.object({ id: z.guid(), ...anchorSchema }).nullable(), spotlight: z.object({ upcoming: z.boolean(), ...anchorSchema }).nullable() });
export type Curriculum = z.infer<typeof curriculumSchema>;
export type CurriculumLesson = Curriculum["lessons"][number];
export const CURRICULUM_PAGE_SIZE = 100;
export const lessonPlaceSchema = z.object({ path: pathSchema, next: z.object({ id: z.guid(), title: z.string() }).nullable(), blocker: blockerSchema });
export type LessonPlace = z.infer<typeof lessonPlaceSchema>;
const artworkRefSchema = z.object({ artwork: z.string(), color: z.string().nullable() });
/** Own artwork only (no inheritance); ids are unvalidated catalog references. */
export const curriculumArtworkSchema = z.object({
  academy: artworkRefSchema.nullable(),
  sections: z.array(artworkRefSchema.extend({ id: z.guid() })),
  lessons: z.array(artworkRefSchema.extend({ id: z.guid() })),
});
export type CurriculumArtwork = z.infer<typeof curriculumArtworkSchema>;
export const learningLessonSchema = z.object({
  id: z.guid(), title: z.string(), description: z.string(), accessDays: z.number().int().positive(), access: accessSchema, extensionAvailable: z.boolean(),
  couponType: z.string().nullable().optional(), prerequisitesMet: z.boolean().default(true),
  progress: lessonProgressSchema.optional(),
  prerequisites: z.array(z.object({ lessonId: z.guid(), kind: z.enum(["access", "assignment", "exam"]), assessmentId: z.guid().nullable(), lessonTitle: z.string(), title: z.string(), submitted: z.boolean() })).default([]),
  items: z.array(z.object({ id: z.guid(), kind: z.enum(["explanation", "document", "assessment", "answer"]), title: z.string(), available: z.boolean(), assessmentKind: z.preprocess((value: unknown) => value === "quiz" ? "exam" : value, z.enum(["assignment", "exam"]).nullable()), assessmentId: z.guid().nullish() })),
});
export type LearningLesson = z.infer<typeof learningLessonSchema>;
export const materialSchema = z.object({ kind: z.enum(["video", "document"]), playbackId: z.string().nullable(), storagePath: z.string().nullable(), expiresAt: z.string(), youtubeId: z.string().regex(/^[A-Za-z0-9_-]{11}$/).nullable().optional(), durationSeconds: z.number().positive().nullable().optional() });
export function normalizeLessonCode(value: string) { return normalizeCoupon(value); }
export function isValidAccessCode(value: string) { return REDEMPTION_PATTERN.test(value); }
export const redeemInput = requestInput.extend({ code: z.string().max(100).transform(normalizeLessonCode).refine(isValidAccessCode, "Enter a valid coupon.") });
export function learningDate(value: string | null) { return value ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(value)) : "—"; }

export function learningError(error: { message?: string; code?: string } | null) {
  if (!error) return;
  const messages: Record<string, string> = {
    EDRA_SESSION_INACTIVE: "Your session has ended. Sign in again.",
    forbidden: "You do not have permission for this action.", student_unavailable: "This student account or placement is unavailable.",
    content_unavailable: "This lesson is not available.", year_closed: "This academic year is closed.",
    content_conflict: "Access or published content changed. Close this action, refresh and review again.",
    request_conflict: "This request no longer matches. Close the action and start again.",
    previous_access_required: "This lesson needs a previous access grant before it can be extended.",
    access_not_expired: "Your access has not expired yet.", access_revoked: "This access has been revoked.",
    extension_used: "Your academy’s extension for this academic year has already been used.",
    code_unavailable: "This coupon is not available.", code_used: "This code, or your code allowance for this lesson, has already been used.",
    coupon_type_mismatch: "This coupon does not match this lesson’s track and coupon type.",
    prerequisites_required: "Complete this lesson’s unlock and submission requirements first.",
    coupon_rate_limited: "Too many coupon attempts. Try again in ten minutes.",
    coupon_type_exists: "A coupon type with this name already exists in this scope.",
    coupon_type_in_use: "Lessons still use this coupon type. Change their coupon type first.",
    access_required: "Active lesson access is required.", material_unavailable: "This material is not available.",
    progress_unavailable: "Playback progress is unavailable. Close the video and reopen it.",
    lesson_order_required: "Finish the earlier required lesson first.",
    validation: "Check the fields and try again.",
  };
  // Database exceptions arrive as the message (P0001); keep the code for transports that map it.
  const code = error.code && messages[error.code] ? error.code : error.message ?? error.code ?? "unknown";
  throw Object.assign(new Error(messages[code] ?? "Could not complete this action. Please retry."), { code });
}

/** The database code a learning read failed with (for example `student_unavailable`), or null for other failures. */
export function learningErrorCode(error: unknown): string | null {
  return error instanceof Error && typeof (error as { code?: unknown }).code === "string" ? (error as unknown as { code: string }).code : null;
}
