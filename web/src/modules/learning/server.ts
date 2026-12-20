import "@tanstack/react-start/server-only";

import { listMyAssignments } from "@/modules/assignments/server";
import { studentAssignmentStatus } from "@/modules/assignments/student/components/status";
import { listMyStudentAcademies, type StudentAcademyLink } from "@/modules/students/server";
import { academyDateTime, academyInstant } from "@/lib/academy-time";
import { studentAcademyPath } from "@/lib/routing";
import { monthGrid, shiftDay, weekDays } from "@/modules/calendar/events";
import { sortEvents, studentCalendarEvents } from "./calendar";
import { eachAcademy, readMyAssignments, readMyCurriculum, readMyExams, readMyLessons, type AcademyItems, type Scope } from "./data";
import { readMyAssessmentDates, readMyAttendance, readMyClasses, readMyResults } from "./records";
import { lessonStarted } from "./started";

// Only what the header filter renders reaches the browser.
const slim = (academies: StudentAcademyLink[]) => academies.map(({ slug, name, access }) => ({ slug, name, access }));

function flatten<T>(groups: AcademyItems<T>[]) {
  return groups.flatMap(({ academy, items }) => (items ?? []).map((item) => ({ item, academy: { name: academy.name, slug: academy.slug } })));
}

/**
 * Home reads every academy once; the browser filters by academy so switching never refetches.
 * Each item carries its academy slug, and only rendered fields reach the browser.
 */
export async function loadLearningHome() {
  const inPerson = (academy: StudentAcademyLink) => academy.participationType === "in_person";
  const [lessons, assignments, exams, academies, results, attendance] = await Promise.all([
    readMyLessons(undefined), readMyAssignments(undefined), readMyExams(undefined), listMyStudentAcademies(),
    eachAcademy(undefined, (academy) => readMyResults(academy.id)),
    eachAcademy(undefined, (academy) => readMyAttendance(academy.id), inPerson),
  ]);
  const tag = (academy: StudentAcademyLink) => ({ slug: academy.slug, name: academy.name });
  const work = flatten(assignments);
  // Dated work first, soonest due on top.
  const due = work.filter(({ item }) => !item.receipt && !item.result && !item.blockedReason)
    .sort((a, b) => Number(a.item.dueAt === null) - Number(b.item.dueAt === null) || (a.item.dueAt ?? "").localeCompare(b.item.dueAt ?? ""))
    .map(({ item, academy }) => ({ id: item.id, title: item.title, academy, dueAt: item.dueAt, status: studentAssignmentStatus(item) }));
  const awaiting = work.filter(({ item }) => item.receipt && !item.result && !item.blockedReason)
    .map(({ item, academy }) => ({ id: item.id, title: item.title, academy, submittedAt: item.receipt!.submittedAt }));
  const upcoming = flatten(exams).filter(({ item }) => ["start", "resume", "not_yet_open"].includes(item.action))
    .map(({ item, academy }) => ({ examId: item.examId, title: item.title, academy, action: item.action, opensAt: item.action === "not_yet_open" ? item.opensAt : null }));
  const courses = flatten(lessons).map(({ item, academy }) => {
    const artwork = item.artworks?.[0] ?? item.academyArtwork;
    return {
      id: item.id, title: item.title, academy, completed: item.progress?.completed ?? 0, total: item.progress?.total ?? 0, started: lessonStarted(item),
      ...(artwork ? { artwork } : {}),
    };
  });
  const failed = [
    ...[lessons, assignments, exams].flat().filter((group) => group.items === null).map((group) => group.academy),
    ...[...results, ...attendance].filter((read) => read.failed).map((read) => read.academy),
  ];
  return {
    academies: academies.map(({ slug, name, access, participationType }) => ({ slug, name, access, participationType })),
    courses, due, awaiting, upcoming,
    failed: [...new Map(failed.map((academy) => [academy.slug, tag(academy)])).values()],
    results: results.flatMap(({ academy, data }) => (data ?? []).map((item) => ({
      ...item, academy: tag(academy), href: academy.access === "active" ? studentAcademyPath(academy.slug, `${item.kind}s/${item.id}`) : null,
    }))),
    attendance: attendance.flatMap(({ academy, data }) => (data ?? []).map((item) => ({ ...item, academy: tag(academy) }))),
    /** Academies whose results or attendance could not be read; the sheet shows them as failed. */
    unread: { results: results.filter((read) => read.failed).map((read) => read.academy.slug), attendance: attendance.filter((read) => read.failed).map((read) => read.academy.slug) },
  };
}
export type LearningHomeData = Awaited<ReturnType<typeof loadLearningHome>>;

/** Announced results for this student in one academy, keyed by assessment id. */
export async function loadMyAcademyResults(academyId: string): Promise<Record<string, { total: string; maxScore: string; publishedAt: string }>> {
  const items = await readMyResults(academyId);
  return Object.fromEntries(items.map((item) => [item.id, { total: item.total, maxScore: item.maxScore, publishedAt: item.publishedAt }]));
}

/** Assignment IDs attached to a lesson that the student has already started (draft or submission). */
export async function loadMyLessonStartedAssignments(academyId: string, lessonId: string): Promise<string[]> {
  const result = await listMyAssignments({ academyId, page: 1, search: "", lessonId });
  if (!result.ok) return [];
  return result.data.items.filter((item) => item.started).map((item) => item.id);
}

/** My lessons as a curriculum tree per academy; Show all adds eligible and upcoming lessons. Search runs in the database after authorization. */
export async function loadLearningLessons(args: { userId: string; all: boolean; active?: boolean; search: string; scope?: Scope }) {
  const active = Boolean(args.active);
  const [groups, academies] = await Promise.all([readMyCurriculum(args.scope, args.search, args.all), listMyStudentAcademies()]);
  return { ...args, active, academies: slim(academies),
    groups: groups.map(({ academy, curriculum, failed }) => ({ academy: { id: academy.id, slug: academy.slug, name: academy.name }, curriculum, failed })) };
}
export type LearningLessonsData = Awaited<ReturnType<typeof loadLearningLessons>>;

export async function loadLearningAssignments(args: { scope?: Scope; lesson?: string }) {
  const lessonId = args.scope && args.lesson ? args.lesson : undefined;
  const [groups, academies] = await Promise.all([readMyAssignments(args.scope, lessonId), listMyStudentAcademies()]);
  const course = lessonId ? groups.flatMap((group) => group.items ?? []).find((item) => item.lesson?.id === lessonId)?.lesson?.title : undefined;
  return {
    ...args, academies, course,
    groups: groups.map((group) => ({ ...group, items: group.items?.map((item) => ({
      id: item.id, title: item.title, dueAt: item.dueAt, required: item.required,
      lesson: lessonId ? null : item.lesson,
      status: studentAssignmentStatus(item),
      started: item.started,
      submitted: item.receipt ? { submittedAt: item.receipt.submittedAt, late: item.receipt.late } : null,
      score: item.result ? { total: item.result.total, maxScore: item.result.maxScore } : null,
    })) ?? null })),
  };
}
export type LearningAssignmentsData = Awaited<ReturnType<typeof loadLearningAssignments>>;

export async function loadLearningExams(args: { scope?: Scope }) {
  const [groups, academies] = await Promise.all([readMyExams(args.scope), listMyStudentAcademies()]);
  return {
    ...args, academies,
    groups: groups.map((group) => ({ ...group, items: group.items?.map((exam) => ({
      examId: exam.examId, title: exam.title, action: exam.action, timeLimitMinutes: exam.timeLimitMinutes,
      opensAt: exam.action === "not_yet_open" ? exam.opensAt : null, closesAt: ["start", "resume"].includes(exam.action) ? exam.closesAt : null,
    })) ?? null })),
  };
}
export type LearningExamsData = Awaited<ReturnType<typeof loadLearningExams>>;


/** Classes, deadlines and exam windows for the Sunday-first Cairo week or six-week month grid around `date`; each academy and each source can fail alone. */
export async function loadLearningCalendar(args: { scope?: Scope; date?: string; view?: string }) {
  const today = academyDateTime(new Date().toISOString()).date;
  const anchor = args.date && /^\d{4}-\d{2}-\d{2}$/.test(args.date) && academyInstant(args.date, "12:00") ? args.date : today;
  const view: "month" | "week" | "agenda" = args.view === "week" || args.view === "agenda" ? args.view : "month";
  const days = view === "month" ? monthGrid(anchor) : weekDays(anchor);
  // Midday bounds a day either side survive daylight-saving midnights; events are cut to the shown dates.
  const from = academyInstant(shiftDay(days[0], -1), "12:00")!, to = academyInstant(shiftDay(days.at(-1)!, 1), "12:00")!;
  const slug = args.scope?.slug;
  const [classes, dates, academies] = await Promise.all([
    eachAcademy(slug, (academy) => readMyClasses(academy.id, days[0], days.at(-1)!)),
    eachAcademy(slug, (academy) => readMyAssessmentDates(academy.id, from, to)),
    listMyStudentAcademies(),
  ]);
  const events = sortEvents(classes.flatMap(({ academy, data }) => studentCalendarEvents(days, { name: academy.name, slug: academy.slug }, data,
    dates.find((entry) => entry.academy.id === academy.id)?.data ?? null)));
  const failures = [
    ...classes.filter((entry) => entry.failed).map((entry) => `${entry.academy.name} classes`),
    ...dates.filter((entry) => entry.failed).map((entry) => `${entry.academy.name} assignments and exams`),
  ];
  return { scope: args.scope, date: anchor, view, days, today, academies: slim(academies), events, failures };
}
export type LearningCalendarData = Awaited<ReturnType<typeof loadLearningCalendar>>;
