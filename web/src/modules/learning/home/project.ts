import { academyDateTime } from "@/lib/academy-time";
import type { Curriculum, CurriculumLesson } from "@/modules/content/server";

import type { MyAssessmentDates, MyAttendance, MyClasses, MyResult } from "../records";
import { lessonStarted } from "../started";

/**
 * Pure projections for the native student Home (GET /api/v1/student/home). Every input is already
 * authorized and filtered by the database as the calling student; these functions only group, order
 * and trim trusted rows. They never widen visibility or decide access.
 */

export type Access = "active" | "suspended" | "not_started" | "no_current_year";

/**
 * Which Home areas the server will serve for an academy, so the app can explain a restriction instead
 * of showing a failure. Advisory: every read and command is still enforced by the database.
 * Suspension and a not-yet-started year keep the ID and official records; they close lessons and work.
 */
export function allowedAreas(access: Access, hasRecord: boolean) {
  const current = hasRecord && access !== "no_current_year";
  return { learning: access === "active", work: access === "active", records: current, id: current };
}

type Unit = { id: string; name: string; artwork: string | null; artworkColor: string | null };
type Published = Extract<CurriculumLesson, { upcoming: null }>;

export type ContinueCard = {
  academyId: string;
  unit: Unit | null;
  lesson: { id: string; title: string };
  progress: { completed: number; total: number };
  lastActiveAt: string | null;
};

const MAX_CONTINUE = 10;

/**
 * Continue learning: one card per started, unfinished unit (top-level section) of My lessons with a
 * lesson the student can open now. The academy's resume lesson (most recently watched, active,
 * unblocked, unfinished) is used when it is in the unit; otherwise the first unfinished active,
 * unblocked lesson in authored order. A lesson placed outside any unit is its own card without a unit.
 * Most recent activity first, then academies and curriculum order as given.
 */
export function continueLearning(groups: { academyId: string; curriculum: Pick<Curriculum, "lessons" | "resume">; units: Unit[] | null }[]): ContinueCard[] {
  const recent: ContinueCard[] = [], rest: ContinueCard[] = [];
  for (const { academyId, curriculum, units } of groups) {
    const buckets = new Map<string, { unit: Unit | null; lessons: Published[] }>();
    for (const lesson of curriculum.lessons) {
      if (lesson.upcoming !== null) continue;
      const root = lesson.path[0];
      const key = root ? `unit:${root.id}` : `lesson:${lesson.id}`;
      if (!buckets.has(key)) {
        const known = root ? units?.find((unit) => unit.id === root.id) : undefined;
        buckets.set(key, { unit: root ? known ?? { id: root.id, name: root.name, artwork: null, artworkColor: null } : null, lessons: [] });
      }
      buckets.get(key)!.lessons.push(lesson);
    }
    for (const { unit, lessons } of buckets.values()) {
      const completed = lessons.reduce((sum, lesson) => sum + (lesson.progress?.completed ?? 0), 0);
      const total = lessons.reduce((sum, lesson) => sum + (lesson.progress?.total ?? 0), 0);
      if (completed >= total || !lessons.some((lesson) => lessonStarted(lesson))) continue;
      const openable = (lesson: Published) => lesson.access.status === "active" && !lesson.blocker
        && (lesson.progress?.completed ?? 0) < (lesson.progress?.total ?? 0);
      const resumed = curriculum.resume ? lessons.find((lesson) => lesson.id === curriculum.resume!.id && openable(lesson)) : undefined;
      const next = resumed ?? lessons.find(openable);
      if (!next) continue;
      const card = { academyId, unit, lesson: { id: next.id, title: next.title }, progress: { completed, total }, lastActiveAt: resumed ? curriculum.resume!.at : null };
      (resumed ? recent : rest).push(card);
    }
  }
  recent.sort((a, b) => Date.parse(b.lastActiveAt!) - Date.parse(a.lastActiveAt!));
  return [...recent, ...rest].slice(0, MAX_CONTINUE);
}

export type TodayItem =
  | { kind: "class"; academyId: string; sessionId: string | null; scheduleId: string | null; title: string; startsAt: string; endsAt: string | null; location: string | null; live: boolean }
  | { kind: "assignment_due"; academyId: string; id: string; title: string; dueAt: string }
  | { kind: "exam"; academyId: string; id: string; title: string; phase: "opens" | "closes" | "open"; opensAt: string; closesAt: string | null };

type ClassItem = Extract<TodayItem, { kind: "class" }>;

/** Session and planned classes as instants. Planned rows give Cairo wall times on their day. */
export function classItems(academyId: string, classes: MyClasses, instant: (day: string, time: string) => string | null): ClassItem[] {
  const sessions = classes.sessions.map((session): ClassItem => ({
    kind: "class", academyId, sessionId: session.id, scheduleId: null, title: session.title,
    startsAt: session.startedAt, endsAt: session.endsAt, location: session.location, live: session.live,
  }));
  const planned = classes.planned.flatMap((plan): ClassItem[] => {
    const startsAt = instant(plan.day, plan.startsAt.slice(0, 5));
    if (!startsAt) return [];
    return [{
      kind: "class", academyId, sessionId: null, scheduleId: plan.scheduleId, title: plan.title,
      startsAt, endsAt: instant(plan.day, plan.endsAt.slice(0, 5)), location: plan.location, live: false,
    }];
  });
  return [...sessions, ...planned];
}

const sortAt = (item: TodayItem) => item.kind === "class" ? item.startsAt : item.kind === "assignment_due" ? item.dueAt
  : item.phase === "closes" ? item.closesAt! : item.opensAt;

/**
 * Today on the Cairo date `today`: classes starting today or still live, assignment deadlines due
 * today and exam windows. An exam window is its availability, never an attempt timer; `opens` and
 * `closes` mark the edge falling today and `open` a window that spans the whole day.
 */
export function todayItems(today: string, sources: { academyId: string; classes: ClassItem[]; dates: MyAssessmentDates | null }[]): TodayItem[] {
  const on = (iso: string) => academyDateTime(iso).date === today;
  const items: TodayItem[] = [];
  for (const { academyId, classes, dates } of sources) {
    items.push(...classes.filter((item) => on(item.startsAt) || item.live));
    for (const work of dates?.assignments ?? []) if (on(work.dueAt)) items.push({ kind: "assignment_due", academyId, id: work.id, title: work.title, dueAt: work.dueAt });
    for (const exam of dates?.exams ?? []) {
      const opens = on(exam.opensAt), closes = exam.closesAt !== null && on(exam.closesAt);
      const started = academyDateTime(exam.opensAt).date <= today;
      const ending = exam.closesAt !== null && academyDateTime(exam.closesAt).date >= today;
      if (!opens && !closes && !(started && ending)) continue;
      items.push({ kind: "exam", academyId, id: exam.id, title: exam.title, phase: opens ? "opens" : closes ? "closes" : "open", opensAt: exam.opensAt, closesAt: exam.closesAt });
    }
  }
  return items.sort((a, b) => Date.parse(sortAt(a)) - Date.parse(sortAt(b)) || a.kind.localeCompare(b.kind));
}

/** The class that is live now or starts next, for a new term without progress. */
export function nextClass(classes: ClassItem[], now: Date): ClassItem | null {
  const at = now.getTime();
  return classes.filter((item) => item.live || Date.parse(item.startsAt) >= at)
    .sort((a, b) => Number(b.live) - Number(a.live) || Date.parse(a.startsAt) - Date.parse(b.startsAt))[0] ?? null;
}

/** Results summary: the count and the most recently announced total. Zero and null before the first. */
export function resultsSummary(groups: { academyId: string; items: MyResult[] }[]) {
  const all = groups.flatMap(({ academyId, items }) => items.map((item) => ({ ...item, academyId })));
  const latest = all.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))[0];
  return {
    count: all.length,
    latest: latest ? { academyId: latest.academyId, kind: latest.kind, id: latest.id, title: latest.title, total: latest.total, maxScore: latest.maxScore, publishedAt: latest.publishedAt, correctedAt: latest.correctedAt } : null,
  };
}

/** Attendance totals over finalized records: attended counts present and late. Zeros before the first class. */
export function attendanceSummary(groups: { items: MyAttendance[] }[]) {
  const all = groups.flatMap(({ items }) => items);
  const count = (status: MyAttendance["status"]) => all.filter((item) => item.status === status).length;
  const present = count("present"), late = count("late");
  return {
    attended: present + late, total: all.length,
    counts: { present, late, absent: count("absent"), excused: count("excused") },
    lastClassAt: all.map((item) => item.startedAt).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null,
  };
}
