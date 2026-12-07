import { queryOptions } from "@tanstack/react-query";
import { loadStaffStudentLearning } from "@/modules/content";
import { loadStudentAttendance } from "@/modules/attendance";
import { loadStudentAssessments } from "@/modules/assessments";
import type { StudentRecord } from "./types";

export type StudentLearningData = Awaited<ReturnType<typeof loadStaffStudentLearning>>;
export type StudentLesson = StudentLearningData["lessons"][number];
export type StudentAssessmentData = Awaited<ReturnType<typeof loadStudentAssessments>>;
export type StudentAttendanceData = Awaited<ReturnType<typeof loadStudentAttendance>>;
export type StudentAttendanceRow = StudentAttendanceData[number];

/** Part of the learning cache key, so a placement change never shows the old placement's lessons. */
export const studentPlacement = (student: StudentRecord) => [student.academicYearId, student.levelId, student.trackId ?? "", student.participationType, student.archivedAt ?? "", student.onlineAccount].join(":");

export const studentLearningOptions = (academyId: string, recordId: string, page = 0, placement = "") => queryOptions({
  queryKey: ["learning", academyId, "staff-student", recordId, page, placement],
  queryFn: ({ signal }) => loadStaffStudentLearning(academyId, recordId, page * 24, signal), staleTime: 30_000,
});
export const studentAttendanceOptions = (academyId: string, yearId: string, recordId: string) => queryOptions({
  queryKey: ["attendance", academyId, "student", yearId, recordId],
  queryFn: ({ signal }) => loadStudentAttendance(academyId, yearId, recordId, signal), staleTime: 30_000,
});
export const studentAssessmentOptions = (academyId: string, recordId: string, page = 0) => queryOptions({
  queryKey: ["assessments", academyId, "student", recordId, page],
  queryFn: ({ signal }) => loadStudentAssessments(academyId, recordId, page * 24, signal),
  // Returning from marking must revalidate the result, as in the staff assessment list.
  staleTime: 0,
});
export const lessonCompleted = (lesson: StudentLesson) => lesson.progress.total > 0 && lesson.progress.completed === lesson.progress.total;
export const expiredUnfinishedLessons = (lessons: StudentLesson[]) => lessons.filter(lesson => lesson.access.status === "expired" && lesson.progress.total > lesson.progress.completed);

export const awaitingMarking = (items: StudentAssessmentData["items"]) => items.filter(item => !item.complete && (item.work === "submitted" || item.work === "late"));
export const pendingCorrections = (items: StudentAssessmentData["items"]) => items.filter(item => item.publicationState === "pending_correction");
export const missingAssessments = (items: StudentAssessmentData["items"]) => items.filter(item => item.work === "not_received" || item.work === "missing");

export { weeklyAttendanceTrend, attendanceWindowRate, type AttendanceWeek } from "@/components/shared/student-overview/trends";

export type LearningSnapshot = {
  total: number;
  completed: number;
  started: number;
  loaded: number;
  access: { active: number; expired: number; locked: number; revoked: number };
  items: { completed: number; total: number };
  watch: { watchedSeconds: number; durationSeconds: number; trackedVideos: number };
  expiredUnfinished: StudentLesson[];
  /** Chronological lesson completion percentages (oldest to newest within the loaded page) for sparklines. */
  lessonSeries: (number | null)[];
};

/** Derives per-lesson access counts and tracked item totals strictly from the loaded lessons page. */
export function learningSnapshot(data: StudentLearningData): LearningSnapshot {
  const access = { active: 0, expired: 0, locked: 0, revoked: 0 };
  let itemsCompleted = 0;
  let itemsTotal = 0;
  let watchedSeconds = 0;
  let durationSeconds = 0;
  let trackedVideos = 0;
  const expiredUnfinished: StudentLesson[] = [];

  for (const lesson of data.lessons) {
    access[lesson.access.status] += 1;
    itemsCompleted += lesson.progress.completed;
    itemsTotal += lesson.progress.total;
    if (lesson.access.status === "expired" && lesson.progress.total > lesson.progress.completed) {
      expiredUnfinished.push(lesson);
    }
    for (const item of lesson.progress.items) {
      if (item.durationSeconds && item.durationSeconds > 0) {
        trackedVideos += 1;
        durationSeconds += item.durationSeconds;
        watchedSeconds += Math.min(item.watchedSeconds ?? 0, item.durationSeconds);
      } else if (item.watchedSeconds && item.watchedSeconds > 0) {
        watchedSeconds += item.watchedSeconds;
      }
    }
  }

  const lessonSeries = [...data.lessons]
    .reverse()
    .map(lesson => (lesson.progress.total > 0 ? Math.round((lesson.progress.completed / lesson.progress.total) * 100) : null));

  return {
    total: data.total,
    completed: data.completed,
    started: data.started,
    loaded: data.lessons.length,
    access,
    items: { completed: itemsCompleted, total: itemsTotal },
    watch: { watchedSeconds, durationSeconds, trackedVideos },
    expiredUnfinished,
    lessonSeries,
  };
}

const DAY_MS = 86_400_000;
export { DAY_MS };
