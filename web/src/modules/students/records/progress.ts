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

export type TimelineMark = { kind: "opened" | "watched" | "expired" | "revoked"; at: number; current?: boolean };
export type TimelineRow = { lessonId: string; title: string; marks: TimelineMark[]; span: { from: number; to: number } | null; lane: number };

/**
 * Each lesson's dated playback events and its elapsed open-to-finish span, on lanes: a lesson shares a lane only
 * with lessons whose events end more than `gap` ms before its own begin, so overlapping marks stay separately selectable.
 */
export function timeline(activity: StudentActivity, gap = 0) {
  const rows: Omit<TimelineRow, "lane">[] = [];
  for (const lesson of activity.lessons) {
    const { viewing } = lesson;
    const marks: TimelineMark[] = [];
    const opened = viewing.firstOpenedAt ? Date.parse(viewing.firstOpenedAt) : null;
    if (opened !== null) marks.push({ kind: "opened", at: opened });
    for (const finish of viewing.finishes) marks.push({ kind: "watched", at: Date.parse(finish.at), current: finish.current });
    for (const at of lesson.expiries) marks.push({ kind: "expired", at: Date.parse(at) });
    for (const at of lesson.revocations) marks.push({ kind: "revoked", at: Date.parse(at) });
    if (!marks.length) continue;
    marks.sort((a, b) => a.at - b.at);
    const finished = viewing.finishedAt ? Date.parse(viewing.finishedAt) : null;
    rows.push({ lessonId: lesson.id, title: lesson.title, marks, span: opened !== null && finished !== null && finished >= opened ? { from: opened, to: finished } : null });
  }
  rows.sort((a, b) => a.marks[0].at - b.marks[0].at || a.title.localeCompare(b.title));
  const ends: number[] = [];
  const laned = rows.map(row => {
    const from = row.marks[0].at; const to = row.marks[row.marks.length - 1].at;
    let lane = ends.findIndex(end => end + gap < from);
    if (lane < 0) { lane = ends.length; ends.push(to); } else ends[lane] = to;
    return { ...row, lane };
  });
  return { rows: laned, lanes: ends.length };
}
