type Progress = { items: { completed: boolean; watchedSeconds?: number }[]; completed?: number; total?: number };

/** Started means at least one item was completed or partly watched. */
export function lessonStarted(lesson: { progress?: Progress }) {
  return lesson.progress?.items.some((item) => item.completed || (item.watchedSeconds ?? 0) > 0) ?? false;
}

/** Finished covers both completed courses (every tracked item done) and expired ones, including access whose end has passed since it was read. */
export function lessonFinished(lesson: { progress?: Progress; access: { status: string; expiresAt?: string | null } }, now = Date.now()) {
  return lessonStatus(lesson, now) !== "active";
}

export const LESSON_STATUSES = ["active", "finished", "completed", "expired"] as const;
export type LessonStatus = typeof LESSON_STATUSES[number];

/** Finished means completion and expiry coincide; the other statuses are exclusive. */
export function lessonStatus(lesson: { progress?: Progress; access: { status: string; expiresAt?: string | null } }, now = Date.now()): LessonStatus {
  const { completed = 0, total = 0 } = lesson.progress ?? {};
  const expired = lesson.access.status === "expired" || (lesson.access.status === "active" && !!lesson.access.expiresAt && new Date(lesson.access.expiresAt).getTime() <= now);
  const complete = total > 0 && completed === total;
  if (complete && expired) return "finished";
  if (complete) return "completed";
  return expired ? "expired" : "active";
}

/** Discover's marketplace status: a coupon redeemed or access granted, even if it has since expired. */
export const PURCHASE_STATUSES = ["purchased", "not_purchased"] as const;
export type PurchaseStatus = typeof PURCHASE_STATUSES[number];
export function purchaseStatus(lesson: { access: { status: string } }): PurchaseStatus {
  return lesson.access.status === "active" || lesson.access.status === "expired" ? "purchased" : "not_purchased";
}

export type ListStatus = LessonStatus | PurchaseStatus;
export const STATUS_LABELS: Record<ListStatus, string> = { active: "Active", finished: "Finished", completed: "Completed", expired: "Expired", purchased: "Purchased", not_purchased: "Not purchased" };
/** My courses filters by progress; Discover by purchase. */
export const listStatuses = (started: boolean): readonly ListStatus[] => started ? LESSON_STATUSES : PURCHASE_STATUSES;
