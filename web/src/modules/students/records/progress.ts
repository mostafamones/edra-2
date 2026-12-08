import { queryOptions } from "@tanstack/react-query";
import { loadStaffStudentActivity, loadStaffStudentProgress, type StaffProgressLesson, type StaffStudentActivity } from "@/modules/content";
import { studentActivityKey, studentProgressKey } from "./progress-keys";

export type ProgressLesson = StaffProgressLesson;
export type StudentActivity = StaffStudentActivity;
export type ActivityLesson = StudentActivity["lessons"][number];
export const PROGRESS_PAGE = 24;

export const studentProgressOptions = (academyId: string, recordId: string, placement: string, page = 0, search = "") => queryOptions({
  queryKey: studentProgressKey(academyId, recordId, placement, page, search),
  queryFn: ({ signal }) => loadStaffStudentProgress(academyId, recordId, page * PROGRESS_PAGE, search, signal),
  staleTime: 30_000,
});
export const studentActivityOptions = (academyId: string, recordId: string, placement: string) => queryOptions({
  queryKey: studentActivityKey(academyId, recordId, placement),
  queryFn: ({ signal }) => loadStaffStudentActivity(academyId, recordId, signal),
  staleTime: 30_000,
});

export type Outcome = { label: string; tone: "good" | "bad" | "neutral" };

/**
 * The row's summary. Missed needs a finalized mandatory absence from an expected session that taught the lesson,
 * with no qualifying attendance and no completed explanation viewing. Other evidence keeps its own label.
 */
export function progressOutcome(lesson: Pick<ProgressLesson, "attendance" | "viewing">): Outcome {
  const attended = lesson.attendance.some(event => event.status === "present" || event.status === "late");
  const watched = lesson.viewing.status === "watched";
  if (!attended && !watched && lesson.attendance.some(event => event.status === "absent" && event.mandatory && event.expected)) return { label: "Missed", tone: "bad" };
  if (attended && watched) return { label: "Attended and watched", tone: "good" };
  if (attended) return { label: lesson.attendance.some(event => event.replacementFor) && !lesson.attendance.some(event => (event.status === "present" || event.status === "late") && !event.replacementFor) ? "Attended through replacement" : "Attended", tone: "good" };
  if (watched) return { label: "Watched", tone: "good" };
  if (lesson.viewing.status === "partial") return { label: "Partly watched", tone: "neutral" };
  if (lesson.attendance.some(event => event.status === "excused")) return { label: "Excused", tone: "neutral" };
  if (lesson.attendance.some(event => event.status === "unknown")) return { label: "Unknown", tone: "neutral" };
  if (lesson.attendance.some(event => event.status === "absent")) return { label: "Absent", tone: "neutral" };
  if (lesson.viewing.status === "unavailable") return { label: "Viewing unavailable", tone: "neutral" };
  return { label: "No activity recorded", tone: "neutral" };
}

/** Lessons counted in the current backlog: regular, published, in placement, measurable and not yet watched. */
export const inBacklog = (lesson: ActivityLesson) =>
  lesson.regular && lesson.inPlacement && lesson.state === "published" && lesson.viewing.status !== "watched" && lesson.viewing.status !== "unavailable";

export type BacklogHistory = { exact: boolean; points: { at: number; count: number }[] };

/**
 * Backlog over time from actual publications and finishes. A lesson enters when its current explanations were
 * first published, but never before the student's placement or the year's learning start; it leaves at its dated
 * finish. Any unknown date (placement, finish, or lessons beyond the returned bound) makes the history inexact.
 */
export function backlogHistory(activity: StudentActivity, now: number): BacklogHistory {
  const floor = Math.max(activity.placedAt ? Date.parse(activity.placedAt) : -Infinity, activity.learningStartedAt ? Date.parse(activity.learningStartedAt) : -Infinity);
  let exact = !activity.truncated && activity.placedAt !== null;
  const changes: { at: number; delta: number }[] = [];
  for (const lesson of activity.lessons) {
    if (!lesson.regular || !lesson.inPlacement || lesson.state !== "published" || lesson.viewing.status === "unavailable") continue;
    if (!lesson.enteredAt) { exact = false; continue; }
    const entered = Math.max(Date.parse(lesson.enteredAt), floor);
    if (lesson.viewing.status === "watched") {
      if (!lesson.viewing.finishedAt) { exact = false; continue; }
      const left = Date.parse(lesson.viewing.finishedAt);
      // Finished before it applied to this student: never part of their backlog.
      if (left <= entered) continue;
      changes.push({ at: entered, delta: 1 }, { at: left, delta: -1 });
    } else changes.push({ at: entered, delta: 1 });
  }
  changes.sort((a, b) => a.at - b.at || b.delta - a.delta);
  const points: BacklogHistory["points"] = [];
  let count = 0;
  for (const change of changes) {
    count += change.delta;
    if (points.length && points[points.length - 1].at === change.at) points[points.length - 1].count = count;
    else points.push({ at: change.at, count });
  }
  if (points.length) points.push({ at: Math.max(now, points[points.length - 1].at), count });
  return { exact, points };
}

export type TimelineRow = {
  lessonId: string; title: string;
  /** First explanation open, and the current material's dated finish. */
  opened: number | null; finished: number | null;
  watched: boolean; earlierFinishes: number[]; expiries: number[]; revocations: number[];
};

/** One row per lesson with a recorded open or finish, ordered by when it starts on the timeline. */
export function timeline(activity: StudentActivity): TimelineRow[] {
  const at = (value: string) => Date.parse(value);
  return activity.lessons.flatMap(lesson => {
    const { viewing } = lesson;
    const opened = viewing.firstOpenedAt ? at(viewing.firstOpenedAt) : null;
    const finished = viewing.finishedAt ? at(viewing.finishedAt) : null;
    if (opened === null && !viewing.finishes.length) return [];
    return [{
      lessonId: lesson.id, title: lesson.title, opened, finished, watched: viewing.status === "watched",
      earlierFinishes: viewing.finishes.filter(finish => !finish.current).map(finish => at(finish.at)),
      expiries: lesson.expiries.map(at), revocations: lesson.revocations.map(at),
    }];
  }).sort((a, b) => (a.opened ?? a.finished ?? a.earlierFinishes[0]) - (b.opened ?? b.finished ?? b.earlierFinishes[0]) || a.title.localeCompare(b.title));
}
