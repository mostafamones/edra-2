import type { LessonDetail, LessonItem, Prerequisite } from "../../api/studentLessons.ts";
import type { StatusTone } from "../../design/components/Feedback.tsx";
import type { IconName } from "../../design/icons/Icon.tsx";
import type { LessonActions } from "./actions.ts";
import { academyDateTime } from "./library.ts";
import { PAGE_MESSAGES } from "./messages.ts";

/** The lesson's access and progress, as a status line with icon and text (never colour alone). */
export type LessonAccessView = Readonly<{
  title: string;
  tone: StatusTone;
  icon: IconName;
  /** Facts for the state: expiry, the blocker or whom to contact. */
  detail: string | null;
  /** "1 of 4 activities complete", while the lesson has activities and access is active. */
  activities: string | null;
  /** The earlier required lesson to open, when the student can see it. */
  blocker: Readonly<{ lessonId: string; title: string }> | null;
}>;

/**
 * How the lesson page reads its state. Access takes precedence over progress: an expired or revoked lesson
 * never reads Watched, and progress never unlocks anything.
 */
export function lessonAccess(lesson: LessonDetail, academyName: string, locale?: string, hour12?: boolean): LessonAccessView {
  const activities = lesson.progress && lesson.progress.total > 0 ? PAGE_MESSAGES.activities(lesson.progress.completed, lesson.progress.total) : null;
  const until = lesson.access.expiresAt ? PAGE_MESSAGES.accessUntil(academyDateTime(lesson.access.expiresAt, locale, hour12)) : null;
  switch (lesson.state) {
    case "completed":
      return { title: PAGE_MESSAGES.watched, tone: "success", icon: "checkmark-circle-02", detail: until, activities, blocker: null };
    case "resume":
      return { title: PAGE_MESSAGES.inProgress, tone: "info", icon: "play", detail: until, activities, blocker: null };
    case "start":
      return { title: PAGE_MESSAGES.notStarted, tone: "neutral", icon: "play", detail: until, activities, blocker: null };
    case "locked": {
      if (lesson.lockReason === "lesson_order") {
        const title = lesson.blocker?.title?.trim();
        const id = lesson.blocker?.lessonId;
        return {
          title: PAGE_MESSAGES.locked,
          tone: "neutral",
          icon: "lock-password",
          detail: title ? PAGE_MESSAGES.watchFirst(title) : PAGE_MESSAGES.watchEarlier,
          activities,
          blocker: title && id ? { lessonId: id, title } : null,
        };
      }
      return { title: PAGE_MESSAGES.locked, tone: "neutral", icon: "lock-password", detail: null, activities: null, blocker: null };
    }
    case "expired":
      return {
        title: PAGE_MESSAGES.expired,
        tone: "warning",
        icon: "clock-01",
        detail: lesson.access.expiresAt ? academyDateTime(lesson.access.expiresAt, locale, hour12) : null,
        activities: null,
        blocker: null,
      };
    case "revoked":
      return { title: PAGE_MESSAGES.revoked, tone: "danger", icon: "alert-circle", detail: PAGE_MESSAGES.contact(academyName), activities: null, blocker: null };
  }
}

/** "7:08", "1:02:03". */
export function duration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** Which typed action opens an item. */
export type ItemAction = "play" | "document" | "assessment" | "answers";

export type ItemView = Readonly<{
  item: LessonItem;
  icon: IconName;
  /** Kind and facts: "Watched · 5:32", "Paused · 12:44", "Video · 7:08", "Assignment". */
  subtitle: string;
  /** Shown with a lock icon when the item can't be opened now. */
  locked: boolean;
  completed: boolean;
  action: ItemAction;
}>;

const ACTION: Record<LessonItem["kind"], ItemAction> = { explanation: "play", document: "document", assessment: "assessment", answer: "answers" };

/**
 * Order gates explanations. Documents require active access and earned answers keep their own eligibility.
 */
export function itemView(item: LessonItem, lesson: LessonDetail): ItemView {
  const active = lesson.access.status === "active";
  const open = item.available && (
    item.kind === "answer" ||
    (item.kind === "assessment" && (active || lesson.access.status === "expired")) ||
    (item.kind === "document" && active) ||
    (item.kind === "explanation" && active && lesson.state !== "locked")
  );
  const completed = item.progress?.completed === true;
  let subtitle: string;
  let icon: IconName;
  switch (item.kind) {
    case "explanation": {
      icon = completed ? "checkmark-circle-02" : "play";
      const length = item.progress?.durationSeconds;
      const position = item.progress?.positionSeconds;
      if (completed) subtitle = length ? `${PAGE_MESSAGES.watched} · ${duration(length)}` : PAGE_MESSAGES.watched;
      else if (position && position > 0) subtitle = `${PAGE_MESSAGES.paused} · ${duration(position)}`;
      else subtitle = length ? `${PAGE_MESSAGES.video} · ${duration(length)}` : PAGE_MESSAGES.video;
      break;
    }
    case "document":
      icon = "book-open-01";
      subtitle = PAGE_MESSAGES.document;
      break;
    case "assessment":
      icon = "file-edit";
      subtitle = item.assessmentKind === "exam" ? PAGE_MESSAGES.exam : PAGE_MESSAGES.assignment;
      break;
    case "answer":
      icon = "tick-02";
      subtitle = item.assessmentKind === "exam" ? `${PAGE_MESSAGES.answers} · ${PAGE_MESSAGES.exam}` : `${PAGE_MESSAGES.answers} · ${PAGE_MESSAGES.assignment}`;
      break;
  }
  return { item, icon, subtitle, locked: !open, completed, action: ACTION[item.kind] };
}

/** Whether a bound action can open this row now. Unbound actions leave the row without a press action. */
export function itemHandler(view: ItemView, actions: LessonActions): boolean {
  if (view.locked) return false;
  switch (view.action) {
    case "play":
      return Boolean(actions.play);
    case "document":
      return Boolean(actions.openDocument);
    case "assessment":
    case "answers":
      return Boolean(actions.openAssessment && view.item.assessmentId && view.item.assessmentKind);
  }
}

export type PrerequisiteView = Readonly<{
  prerequisite: Prerequisite;
  title: string;
  /** The required lesson, for assessments. */
  subtitle: string | null;
  status: string;
  satisfied: boolean;
}>;

/** Prerequisites to show: only while they are unmet, each with its own state in text. */
export function prerequisiteViews(lesson: LessonDetail): PrerequisiteView[] {
  if (lesson.prerequisitesMet) return [];
  return lesson.prerequisites.map((prerequisite) =>
    prerequisite.kind === "access"
      ? {
          prerequisite,
          title: prerequisite.lessonTitle || prerequisite.title,
          subtitle: null,
          status: prerequisite.satisfied ? PAGE_MESSAGES.unlocked : PAGE_MESSAGES.notUnlocked,
          satisfied: prerequisite.satisfied,
        }
      : {
          prerequisite,
          title: prerequisite.title,
          subtitle: prerequisite.lessonTitle || null,
          status: prerequisite.satisfied ? PAGE_MESSAGES.submitted : PAGE_MESSAGES.notSubmitted,
          satisfied: prerequisite.satisfied,
        },
  );
}

/**
 * The page's primary playback action: the first unfinished available explanation (else the first one),
 * labelled Start, Resume or Watch again. `null` without playable material or access.
 */
export function primaryPlay(lesson: LessonDetail): Readonly<{ item: LessonItem; label: string }> | null {
  if (lesson.state !== "start" && lesson.state !== "resume" && lesson.state !== "completed") return null;
  const videos = lesson.items.filter((item) => item.kind === "explanation" && item.available);
  const item = videos.find((video) => !video.progress?.completed) ?? videos[0];
  if (!item) return null;
  const label = lesson.state === "start" ? PAGE_MESSAGES.start : lesson.state === "completed" ? PAGE_MESSAGES.watchAgain : PAGE_MESSAGES.resume;
  return { item, label };
}

/**
 * An expired, unrevoked lesson whose academy still offers this year's single extension. The extension flow
 * confirms the resulting end time and the server decides; replaying the request can't spend another.
 */
export function canExtend(lesson: LessonDetail): boolean {
  return lesson.state === "expired" && lesson.access.status === "expired" && lesson.extensionAvailable && lesson.prerequisitesMet;
}

/** A coupon can grant access to a lesson without one: never granted, expired or revoked. */
export function canRedeemCoupon(lesson: LessonDetail): boolean {
  if (!lesson.couponType || !lesson.prerequisitesMet) return false;
  return (lesson.state === "locked" && lesson.lockReason === "access") || lesson.state === "expired" || lesson.state === "revoked";
}
