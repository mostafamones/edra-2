import "@tanstack/react-start/server-only";

import { studentAssignmentStatus } from "@/modules/assignments/student/components/status";
import { listMyStudentAcademies, type StudentAcademyLink } from "@/modules/students/server";
import { academyDateTime, academyInstant } from "@/lib/academy-time";
import { studentAcademyPath } from "@/lib/routing";
import { shiftDay, weekDays } from "@/modules/calendar/events";
import { sortEvents, studentCalendarEvents } from "./calendar";
import { eachAcademy, readMyAssignments, readMyExams, readMyUnits, readNow, type AcademyItems, type Scope } from "./data";
import { readMyAssessmentDates, readMyAttendance, readMyClasses, readMyResults } from "./records";
import { unitStarted, type UnitStatus } from "./started";
import type { FieldFilters } from "./params";

const LIMIT = 5;
// Only what the header filter renders reaches the browser.
const slim = (academies: StudentAcademyLink[]) => academies.map(({ slug, name, access }) => ({ slug, name, access }));

function flatten<T>(groups: AcademyItems<T>[]) {
  return groups.flatMap(({ academy, items }) => (items ?? []).map((item) => ({ item, academy: { name: academy.name, slug: academy.slug } })));
}

/** Home across all academies. Filtering and the five-row cut happen here so only rendered fields reach the browser. */
export async function loadLearningHome(scope?: Scope) {
  const [units, assignments, exams, academies, results, attendance] = await Promise.all([
    readMyUnits(scope), readMyAssignments(scope), readMyExams(scope), listMyStudentAcademies(), loadLearningResults({ scope }), loadLearningAttendance({ scope }),
  ]);
  const started = flatten(units).filter(({ item }) => unitStarted(item) && item.progress!.completed < item.progress!.total);
  const open = flatten(assignments).filter(({ item }) => !item.receipt && !item.result && !item.blockedReason);
  const coming = flatten(exams).filter(({ item }) => ["start", "resume", "not_yet_open"].includes(item.action));
  const resume = started.slice(0, LIMIT)
    .map(({ item, academy }) => ({ id: item.id, title: item.title, academy, completed: item.progress!.completed, total: item.progress!.total }));
  // Dated work first, soonest due on top.
  const due = open.sort((a, b) => (a.item.dueAt ?? "~").localeCompare(b.item.dueAt ?? "~")).slice(0, LIMIT)
    .map(({ item, academy }) => ({ id: item.id, title: item.title, academy, dueAt: item.dueAt, status: studentAssignmentStatus(item) }));
  const upcoming = coming.slice(0, LIMIT)
    .map(({ item, academy }) => ({ examId: item.examId, title: item.title, academy, action: item.action, opensAt: item.action === "not_yet_open" ? item.opensAt : null }));
  const failed = [units, assignments, exams].flat().filter((group) => group.items === null).map((group) => group.academy.name);
  // Counts are of the first page per academy, like the lists they summarise.
  const counts = { resume: started.length, due: open.length, upcoming: coming.length };
  const slimGroups = <T>(groups: AcademyItems<T>[]) => groups.map(({ academy, items }) => ({ academy: { id: academy.id, name: academy.name }, items }));
  return {
    scope, academies: slim(academies), resume, due, upcoming, counts, failed: [...new Set(failed)],
    results: slimGroups(results.groups),
    // null when no academy has an in-person record.
    attendance: attendance && slimGroups(attendance.groups),
  };
}
export type LearningHomeData = Awaited<ReturnType<typeof loadLearningHome>>;

export async function loadLearningUnits(args: { started: boolean; search: string; scope?: Scope; view?: "grid" | "list"; statuses?: UnitStatus[]; group?: string; fields?: FieldFilters }) {
  const [groups, now, academies] = await Promise.all([readMyUnits(args.scope, "", { started: args.started, fields: args.fields, group: args.group }), readNow(), listMyStudentAcademies()]);
  return { ...args, groups, now, academies };
}
export type LearningUnitsData = Awaited<ReturnType<typeof loadLearningUnits>>;

export async function loadLearningAssignments(args: { scope?: Scope; unit?: string }) {
  const unitId = args.scope && args.unit ? args.unit : undefined;
  const [groups, academies] = await Promise.all([readMyAssignments(args.scope, unitId), listMyStudentAcademies()]);
  const course = unitId ? groups.flatMap((group) => group.items ?? []).find((item) => item.unit?.id === unitId)?.unit?.title : undefined;
  return {
    ...args, academies, course,
    groups: groups.map((group) => ({ ...group, items: group.items?.map((item) => ({
      id: item.id, title: item.title, dueAt: item.dueAt, required: item.required, unitTitle: unitId ? null : item.unit?.title ?? null, status: studentAssignmentStatus(item),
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


/** One Sunday-first Cairo week of classes, deadlines and exam windows; each academy and each source can fail alone. */
export async function loadLearningCalendar(args: { scope?: Scope; week?: string }) {
  const today = academyDateTime(new Date().toISOString()).date;
  const anchor = args.week && /^\d{4}-\d{2}-\d{2}$/.test(args.week) && academyInstant(args.week, "12:00") ? args.week : today;
  const days = weekDays(anchor);
  // Midday bounds a day either side survive daylight-saving midnights; events are cut to the week's dates.
  const from = academyInstant(shiftDay(days[0], -1), "12:00")!, to = academyInstant(shiftDay(days[6], 1), "12:00")!;
  const slug = args.scope?.slug;
  const [classes, dates, academies] = await Promise.all([
    eachAcademy(slug, (academy) => readMyClasses(academy.id, days[0], days[6])),
    eachAcademy(slug, (academy) => readMyAssessmentDates(academy.id, from, to)),
    listMyStudentAcademies(),
  ]);
  const events = sortEvents(classes.flatMap(({ academy, data }) => studentCalendarEvents(days, { name: academy.name, slug: academy.slug }, data,
    dates.find((entry) => entry.academy.id === academy.id)?.data ?? null)));
  const failures = [
    ...classes.filter((entry) => entry.failed).map((entry) => `${entry.academy.name} classes`),
    ...dates.filter((entry) => entry.failed).map((entry) => `${entry.academy.name} assignments and exams`),
  ];
  return { scope: args.scope, days, today, academies: slim(academies), events, failures };
}
export type LearningCalendarData = Awaited<ReturnType<typeof loadLearningCalendar>>;

/** Latest announced results; an item links to its assessment only while the student can open it. */
export async function loadLearningResults(args: { scope?: Scope }) {
  const [reads, academies] = await Promise.all([eachAcademy(args.scope?.slug, (academy) => readMyResults(academy.id)), listMyStudentAcademies()]);
  return {
    ...args, academies,
    groups: reads.map(({ academy, data, failed }) => ({ academy, hasMore: false, items: failed ? null : (data ?? []).map((item) => ({
      ...item, href: academy.access === "active" ? studentAcademyPath(academy.slug, `${item.kind}s/${item.id}`) : null,
    })) })),
  };
}

/** Online-only academies are left out; null when no academy has an in-person record. */
export async function loadLearningAttendance(args: { scope?: Scope }) {
  const inPerson = (academy: StudentAcademyLink) => academy.participationType === "in_person";
  const [reads, academies] = await Promise.all([eachAcademy(args.scope?.slug, (academy) => readMyAttendance(academy.id), inPerson), listMyStudentAcademies()]);
  if (!academies.some(inPerson)) return null;
  return { ...args, academies: academies.filter(inPerson), groups: reads.map(({ academy, data, failed }) => ({ academy, hasMore: false, items: failed ? null : data ?? [] })) };
}
