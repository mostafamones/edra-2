import { ACADEMY_TIME_ZONE } from "@/modules/schedules";

const startedFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: ACADEMY_TIME_ZONE, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});
const timeFormat = new Intl.DateTimeFormat("en-US", { timeZone: ACADEMY_TIME_ZONE, hour: "numeric", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, weekday: "long", month: "long", day: "numeric" });
const isoDateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: ACADEMY_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const dayMonthFormat = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "2-digit", month: "2-digit" });
const shortDayFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });

/** A server timestamp on the academy clock, e.g. "Mon, Oct 5, 4:52 PM". */
export function formatMoment(iso: string) {
  return startedFormat.format(new Date(iso));
}

/** A weekday and date on the academy clock, e.g. "Friday, 27th November". */
export function formatDay(iso: string) {
  const parts = Object.fromEntries(dayFormat.formatToParts(new Date(iso)).map((part) => [part.type, part.value]));
  const day = Number(parts.day);
  const suffix = day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th";
  return `${parts.weekday}, ${day}${suffix} ${parts.month}`;
}

/** The academy-clock calendar date of an instant, as "YYYY-MM-DD". */
export function academyDate(iso: string) {
  return isoDateFormat.format(new Date(iso));
}

/** The academy-clock day and month, e.g. "05/10". */
export function formatDayMonth(iso: string) {
  const parts = dayMonthFormat.formatToParts(new Date(iso));
  return `${parts.find((part) => part.type === "day")?.value}/${parts.find((part) => part.type === "month")?.value}`;
}

/** Only the academy clock time, e.g. "4:52 PM". */
export function formatClock(iso: string) {
  return timeFormat.format(new Date(iso));
}

/** "Sunday A · First Secondary · Science", "First Secondary", or "First Secondary · Science". */
export function sessionAudience(session: {
  audience: "group" | "level" | "program"; groupName: string | null; levelName: string | null; levelId: string; trackName: string | null;
}) {
  return [
    session.audience === "group" ? session.groupName ?? "Group" : null,
    session.levelName ?? session.levelId,
    session.audience === "level" ? null : session.trackName,
  ].filter(Boolean).join(" · ");
}

export const startedByLabel = (name: string | null) => name ?? "A staff member";

/** A "YYYY-MM-DD" date moved by whole days. */
export function shiftDate(date: string, days: number) {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** The Sunday that starts the academy week containing a "YYYY-MM-DD" date. */
export const weekStart = (date: string) => shiftDate(date, -new Date(`${date}T12:00:00Z`).getUTCDay());

/** "YYYY-MM-DD" days in the calendar's style: "22 Nov – 28 Nov", or "22 Nov" for one day. */
export function formatDays(from: string, to: string) {
  const label = (day: string) => shortDayFormat.format(new Date(`${day}T12:00:00Z`));
  return from === to ? label(from) : `${label(from)} – ${label(to)}`;
}

/** A Sunday-to-Saturday week, e.g. "22 Nov – 28 Nov". */
export const formatWeek = (start: string) => formatDays(start, shiftDate(start, 6));
