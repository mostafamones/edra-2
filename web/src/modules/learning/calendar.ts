import { academyDateTime } from "@/lib/academy-time";
import { studentAcademyPath } from "@/lib/routing";
import { minutes } from "@/modules/calendar/events";

/** One Calendar entry on one Cairo date; minutes from midnight, 1440 being the next midnight. */
export type StudentEvent = {
  id: string; kind: "class" | "assignment" | "exam"; title: string; academy: { name: string; slug: string };
  day: string; start: number; end: number;
  /** Deadlines and long exam windows sit above the time grid. */
  allDay: boolean;
  href: string | null; location?: string | null; live?: boolean;
  opensAt?: string; closesAt?: string | null; dueAt?: string;
};

type Classes = { sessions: { id: string; title: string; startedAt: string; endsAt: string; live: boolean; location: string | null }[]; planned: { scheduleId: string; title: string; day: string; startsAt: string; endsAt: string; location: string | null }[] };
type Dates = { assignments: { id: string; title: string; dueAt: string }[]; exams: { id: string; title: string; opensAt: string; closesAt: string | null }[] };

const LONG_WINDOW = 6 * 60 * 60 * 1000;
const wall = (iso: string) => { const { date, time } = academyDateTime(iso); return { day: date, minute: minutes(time) }; };

/** Splits an interval on Cairo midnight; without an end it is a 30-minute mark at its start. */
function split(start: string, end: string | null, days: readonly string[], base: Omit<StudentEvent, "day" | "start" | "end">): StudentEvent[] {
  const first = wall(start), last = end ? wall(end) : first;
  return days.filter((day) => day >= first.day && day <= last.day).flatMap((day) => {
    const from = day === first.day ? first.minute : 0;
    const to = end ? (day === last.day ? last.minute : 1440) : Math.min(1440, from + 30);
    return to > from ? [{ ...base, id: `${base.id}:${day}`, day, start: from, end: to }] : [];
  });
}

/**
 * One academy's events for `days`. Planned classes arrive already reconciled with the sessions that replaced them.
 * An exam window is its availability, not the attempt timer; without a closing time only its opening shows.
 */
export function studentCalendarEvents(days: readonly string[], academy: { name: string; slug: string }, classes: Classes | null, dates: Dates | null): StudentEvent[] {
  const events: StudentEvent[] = [];
  for (const session of classes?.sessions ?? []) {
    events.push(...split(session.startedAt, session.endsAt, days, { id: `session:${session.id}`, kind: "class", title: session.title, academy, allDay: false, href: null, location: session.location, live: session.live }));
  }
  for (const plan of classes?.planned ?? []) {
    if (!days.includes(plan.day)) continue;
    events.push({ id: `planned:${plan.scheduleId}:${plan.day}:${plan.startsAt}`, kind: "class", title: plan.title, academy, day: plan.day,
      start: minutes(plan.startsAt), end: minutes(plan.endsAt), allDay: false, href: null, location: plan.location });
  }
  for (const item of dates?.assignments ?? []) {
    const due = wall(item.dueAt);
    if (days.includes(due.day)) events.push({ id: `assignment:${item.id}`, kind: "assignment", title: item.title, academy, day: due.day, start: due.minute, end: due.minute,
      allDay: true, dueAt: item.dueAt, href: studentAcademyPath(academy.slug, `assignments/${item.id}`) });
  }
  for (const item of dates?.exams ?? []) {
    const long = !!item.closesAt && Date.parse(item.closesAt) - Date.parse(item.opensAt) > LONG_WINDOW;
    events.push(...split(item.opensAt, item.closesAt, days, { id: `exam:${item.id}`, kind: "exam", title: item.title, academy, allDay: long,
      opensAt: item.opensAt, closesAt: item.closesAt, href: studentAcademyPath(academy.slug, `exams/${item.id}`) }));
  }
  return events;
}

export const sortEvents = (events: StudentEvent[]) => events.sort((a, b) => a.day.localeCompare(b.day) || a.start - b.start || a.id.localeCompare(b.id));
