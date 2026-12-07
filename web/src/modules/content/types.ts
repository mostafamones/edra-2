import { groupByField, type LessonField } from "./fields";
import { z } from "zod";

/** Quizzes were converted to exams with the same IDs; an older stored quiz reference reads as that exam. */
const fromQuiz = (value: unknown) => value === "quiz" ? "exam" : value;

export const itemSchema = z.object({
  id: z.guid(), kind: z.enum(["explanation", "document", "assessment", "answer"]),
  title: z.string().trim().min(1).max(250), assetId: z.guid().optional(),
  assessmentKind: z.preprocess(fromQuiz, z.enum(["assignment", "exam"]).optional()), assessmentId: z.guid().optional(),
  // An attached document belongs to the nearest explanation video stored before it.
  attached: z.literal(true).optional(),
}).strict().superRefine((item, ctx) => {
  if (item.attached && item.kind !== "document") ctx.addIssue({ code: "custom", message: "Only documents attach to a video.", path: ["attached"] });
  if (item.kind !== "assessment" && !item.assetId) ctx.addIssue({ code: "custom", message: "Choose a file.", path: ["assetId"] });
  if ((item.kind === "assessment" || item.kind === "answer") && (!item.assessmentId || !item.assessmentKind))
    ctx.addIssue({ code: "custom", message: "Choose an assessment.", path: ["assessmentId"] });
});
export const accessDaysSchema = z.number().int().min(1, "Enter at least one day.").max(2147483647, "Enter fewer days.");
// Documents saved before the Lesson rename name the source lesson `unitId`; they stay immutable and read as `lessonId`.
export function fromUnitId(value: unknown) {
  if (!value || typeof value !== "object" || !("unitId" in value) || "lessonId" in value) return value;
  const { unitId, ...rest } = value as Record<string, unknown>;
  return { ...rest, lessonId: unitId };
}
export const prerequisiteSchema = z.preprocess(fromUnitId, z.object({ lessonId: z.guid(), kind: z.preprocess(fromQuiz, z.enum(["access", "assignment", "exam"])), assessmentId: z.guid().optional() }).strict().superRefine((value, ctx) => {
  if ((value.kind === "access") !== (value.assessmentId === undefined)) ctx.addIssue({ code: "custom", message: "Choose a valid prerequisite.", path: ["assessmentId"] });
}));
export const documentSchema = z.object({ title: z.string().trim().min(1, "Enter a title.").max(200), description: z.string().max(10000), accessDays: accessDaysSchema.default(7), items: z.array(itemSchema).max(200), couponTypeId: z.guid().nullable().optional(), prerequisites: z.array(prerequisiteSchema).max(100).optional(),
  // Legacy field heading → option selections, kept as stored; no longer written or shown.
  fields: z.record(z.guid(), z.guid()).optional(),
  // The academy lesson type and lesson field, if any. Older documents have neither.
  typeId: z.guid().optional(), fieldId: z.guid().optional() }).strict().superRefine((document, ctx) => {
  if (new Set(document.items.map(i => i.id)).size !== document.items.length) ctx.addIssue({ code: "custom", message: "Material identities must be unique.", path: ["items"] });
  let parent: ContentItem["kind"] | undefined;
  for (const item of document.items) {
    if (!item.attached) parent = item.kind;
    else if (parent !== "explanation") ctx.addIssue({ code: "custom", message: "Attach documents to an explanation video.", path: ["items"] });
  }
});
export type ContentDocument = z.infer<typeof documentSchema>;
export type ContentItem = z.infer<typeof itemSchema>;
export function unattachedUploads<T extends { id: string; lesson_id: string }>(assets: T[], lessonId: string, items: ContentItem[]) {
  const attached = new Set(items.map(item => item.assetId));
  return assets.filter(asset => asset.lesson_id === lessonId && !attached.has(asset.id));
}
/** A lesson's material by kind. An assessment counts as answered once any answer material sits under it. */
export function materialSummary(items: ContentItem[]) {
  const answered = new Set(items.flatMap(item => item.kind === "answer" ? [item.assessmentId] : []));
  const assessments = (kind: ContentItem["assessmentKind"]) => items.filter(item => item.kind === "assessment" && item.assessmentKind === kind).map(item => ({ title: item.title, answered: answered.has(item.assessmentId) }));
  const titles = (kind: ContentItem["kind"]) => items.filter(item => item.kind === kind).map(item => ({ title: item.title }));
  return {
    videos: titles("explanation"), assignments: assessments("assignment"), exams: assessments("exam"), files: titles("document"),
  };
}
/** A prerequisite's assessment comes from the source lesson's working draft; removed ones fall back to their kind. */
export function prerequisiteName(prerequisite: NonNullable<ContentDocument["prerequisites"]>[number], lessons: Pick<ContentLesson, "id" | "draft">[]) {
  const lesson = lessons.find(u => u.id === prerequisite.lessonId);
  const title = lesson?.draft.title ?? "Unavailable lesson";
  if (prerequisite.kind === "access") return title;
  const assessment = lesson?.draft.items.find(item => item.kind === "assessment" && item.assessmentId === prerequisite.assessmentId);
  return `${assessment?.title ?? (prerequisite.kind === "exam" ? "Exam" : "Assignment")} · ${title}`;
}
export type ProgramScope ={ yearId: string; levelId: string; trackId: string | null };
export type ContentLesson = { id: string; academy_id: string; program_id: string; created_by: string; created_at: string; updated_at: string; version: number; state: "draft" | "review" | "published" | "archived"; published_revision: number; published_version: number; review_requested_at: string | null; draft: ContentDocument };
export const STATE_LABELS = { draft: "Draft", review: "In review", published: "Published", archived: "Archived" };
export const LESSON_STATUSES = ["draft", "review", "published"] as const;
/** `fields` keeps lessons with any of these field ids; none keeps all. */
export type LessonView = { group: "none" | "program" | "status" | "field"; sort: "created" | "updated" | "title"; statuses: readonly (typeof LESSON_STATUSES)[number][]; labels: string[]; unlabeled: boolean; fields: string[] };
export const DEFAULT_LESSON_VIEW: LessonView = { group: "none", sort: "created", statuses: LESSON_STATUSES, labels: [], unlabeled: false, fields: [] };
/** Any of the selected labels, or Unlabeled instead of them. */
export function matchesLabels(labelIds: readonly string[], { labels, unlabeled }: Pick<LessonView, "labels" | "unlabeled">) {
  if (unlabeled) return labelIds.length === 0;
  return labels.length === 0 || labels.some(label => labelIds.includes(label));
}
/** A published lesson awaiting review matches either of its two statuses. */
export function matchesStatuses(lesson: Pick<ContentLesson, "state" | "review_requested_at">, statuses: LessonView["statuses"]) {
  return statuses.some(status => status === "review" ? isLessonInReview(lesson) : lesson.state === status);
}
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
/** Cards in display order, by group. `lessons` arrive most recently updated first. Without grouping there is one unnamed group. */
export function arrangeLessons<T extends Pick<ContentLesson, "state" | "draft" | "created_at">>(lessons: T[], view: Pick<LessonView, "group" | "sort">, programOf: (lesson: T) => string, fields: readonly LessonField[] = []) {
  const sorted = view.sort === "title" ? [...lessons].sort((a, b) => byName(a.draft.title, b.draft.title))
    : view.sort === "created" ? [...lessons].sort((a, b) => b.created_at.localeCompare(a.created_at)) : lessons;
  if (view.group === "field") return groupByField(sorted, fields, lesson => lesson.draft.fieldId).map(({ key, label, lessons }) => ({ key: `field:${key}`, label, lessons }));
  if (view.group !== "program" && view.group !== "status") return [{ key: "all", label: "", lessons: sorted }];
  const groups = new Map<string, T[]>();
  for (const lesson of sorted) {
    const label = view.group === "status" ? STATE_LABELS[lesson.state] : programOf(lesson);
    groups.set(label, [...(groups.get(label) ?? []), lesson]);
  }
  const order = Object.values(STATE_LABELS);
  return [...groups].map(([label, lessons]) => ({ key: label, label, lessons })).sort((a, b) => view.group === "status" ? order.indexOf(a.label) - order.indexOf(b.label) : byName(a.label, b.label));
}
export const KIND_LABELS = { explanation: "Explanation video", answer: "Answer", document: "Document", assessment: "Assessment" };
export function canEditLesson(lesson: Pick<ContentLesson, "created_by" | "published_revision" | "state">, userId: string, manager: boolean) {
  return lesson.state !== "archived" && (manager || lesson.created_by === userId);
}
export function isLessonInReview(lesson: Pick<ContentLesson, "state" | "review_requested_at">) {
  return lesson.state === "review" || lesson.review_requested_at != null;
}
export const DOCUMENT_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation"];
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
export type ContentResult<T> = { ok: true; value: T } | { ok: false; message: string };
export function unwrapContent<T>(result: ContentResult<T>): T {
  if (!result.ok) throw new Error(result.message);
  return result.value;
}
