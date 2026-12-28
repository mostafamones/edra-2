import type { CurriculumArtwork, LessonCounts, LessonRow, LessonScope, LibraryAcademy, LibraryEntry } from "../../api/studentLessons.ts";
import type { IconName } from "../../design/icons/Icon.tsx";
import type { StatusTone } from "../../design/components/Feedback.tsx";
import { accessStatus } from "../academy/messages.ts";
import type { LessonTarget, UnitTarget } from "./destinations.ts";
import { LESSONS_MESSAGES } from "./messages.ts";

/** Lesson times are the academy's (Africa/Cairo), whatever the device's zone. */
export const ACADEMY_TIME_ZONE = "Africa/Cairo";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * A unit's progress line and bar. Counts follow the scope, so My lessons and Show all can differ. No bar
 * without a published lesson; upcoming lessons are named only when there are some.
 */
export function unitProgress(counts: LessonCounts): Readonly<{ label: string; fraction: number | null }> {
  const upcoming = counts.upcoming ? plural(counts.upcoming, "upcoming lesson", "upcoming lessons") : null;
  if (counts.total === 0) return { label: upcoming ?? plural(0, "lesson", "lessons"), fraction: null };
  const done =
    counts.completed === counts.total
      ? `Completed · ${plural(counts.total, "lesson", "lessons")}`
      : `${counts.completed} of ${plural(counts.total, "lesson", "lessons")} complete`;
  return { label: upcoming ? `${done} · ${upcoming}` : done, fraction: counts.completed / counts.total };
}

/** "Tue 22 Dec, 4:00 PM" or "Tue 22 Dec, 16:00" in the academy's time zone. */
export function academyDateTime(iso: string, locale?: string, hour12?: boolean): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: ACADEMY_TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: hour12 === false ? "2-digit" : "numeric",
    minute: "2-digit",
    ...(hour12 === undefined ? {} : hour12 ? { hour12: true } : { hourCycle: "h23" }),
  }).format(new Date(iso));
}

/** "3 Dec" in the academy's time zone. */
export function academyDate(iso: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short" }).format(new Date(iso));
}

export type LessonStatus = Readonly<{
  /** The short state label beside the row ("Watched", "Resume", "Locked", …); never colour alone. */
  label: string;
  tone: StatusTone;
  icon: IconName;
  /** A second line with the state's facts (blocker, expiry, schedule, progress), or `null`. */
  detail: string | null;
}>;

/**
 * How a lesson row reads. Access takes precedence over progress (the server already applied it to `state`):
 * an expired or revoked lesson never reads Watched, and a full progress bar never unlocks anything.
 */
export function lessonStatus(row: LessonRow, academyName: string, locale?: string, hour12?: boolean): LessonStatus {
  switch (row.state) {
    case "completed":
      return { label: "Watched", tone: "success", icon: "checkmark-circle-02", detail: null };
    case "resume": {
      const progress = row.progress && row.progress.total > 0 ? `${row.progress.completed} of ${row.progress.total} complete` : null;
      return { label: "Resume", tone: "info", icon: "play", detail: progress };
    }
    case "start":
      return { label: "Start", tone: "neutral", icon: "play", detail: null };
    case "locked":
      if (row.lockReason === "lesson_order") {
        const title = row.blocker?.title?.trim();
        return { label: "Locked", tone: "neutral", icon: "lock-password", detail: title ? `After ${title}` : "After an earlier lesson" };
      }
      return { label: "Locked", tone: "neutral", icon: "lock-password", detail: null };
    case "expired":
      return {
        label: "Expired",
        tone: "warning",
        icon: "clock-01",
        detail: row.access?.expiresAt ? `Access ended ${academyDate(row.access.expiresAt, locale)}` : null,
      };
    case "revoked":
      return { label: "Revoked", tone: "danger", icon: "alert-circle", detail: `Contact ${academyName}` };
    case "upcoming":
      return { label: "Upcoming", tone: "neutral", icon: "calendar-03", detail: row.scheduledFor ? `Opens ${academyDateTime(row.scheduledFor, locale, hour12)}` : null };
  }
}

/** Upcoming first publications have no page yet (lesson detail answers 404). */
export function canOpenLesson(row: LessonRow): boolean {
  return row.state !== "upcoming";
}

/** True ONLY when access has ended AND the lesson has incomplete items (not completed). */
export function isExpiredIncomplete(row: LessonRow): boolean {
  if (row.state !== "expired") return false;
  if (row.progress && row.progress.total > 0 && row.progress.completed >= row.progress.total) return false;
  return true;
}

export function unitTarget(academyId: string, unit: Readonly<{ id: string; title: string }>, show: LessonScope): UnitTarget {
  return { academyId, unitId: unit.id, show, title: unit.title };
}

export function lessonTarget(
  academyId: string,
  lesson: Readonly<{ id: string; title: string; artwork?: CurriculumArtwork }>,
  fallbackArtwork?: CurriculumArtwork,
): LessonTarget {
  const artwork = lesson.artwork ?? fallbackArtwork;
  return { academyId, lessonId: lesson.id, title: lesson.title, ...(artwork !== undefined ? { artwork } : {}) };
}

export type GroupBody =
  | Readonly<{ kind: "entries"; entries: readonly LibraryEntry[]; truncated: boolean }>
  /** Nothing visible in the scope. `broaden` offers Show all from My lessons. */
  | Readonly<{ kind: "empty"; title: string; broaden: boolean }>
  | Readonly<{ kind: "unavailable"; tone: "info" | "danger"; title: string; message?: string }>
  | Readonly<{ kind: "failed"; title: string }>;

/** What one academy's group shows: its entries, an empty scope, its access state or a per-academy retry. */
export function groupBody(group: LibraryAcademy, show: LessonScope): GroupBody {
  switch (group.status) {
    case "failed":
      return { kind: "failed", title: LESSONS_MESSAGES.academyFailed };
    case "unavailable": {
      // `access: active` with `unavailable`: the database refused the read (for example an unavailable offering).
      const status = accessStatus(group.access, group.name);
      return status ? { kind: "unavailable", ...status } : { kind: "unavailable", tone: "info", title: LESSONS_MESSAGES.unavailable };
    }
    case "ok":
      if (group.entries.length) return { kind: "entries", entries: group.entries, truncated: group.truncated };
      return show === "mine" ? { kind: "empty", title: LESSONS_MESSAGES.emptyMine, broaden: true } : { kind: "empty", title: LESSONS_MESSAGES.emptyAll, broaden: false };
  }
}
