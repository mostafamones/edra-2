import { ACADEMY_TIME_ZONE } from "@/modules/schedules";

const startedFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: ACADEMY_TIME_ZONE, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
});
const timeFormat = new Intl.DateTimeFormat("en-US", { timeZone: ACADEMY_TIME_ZONE, hour: "numeric", minute: "2-digit" });

/** A server timestamp on the academy clock, e.g. "Mon, Oct 5, 4:52 PM". */
export function formatMoment(iso: string) {
  return startedFormat.format(new Date(iso));
}

/** A weekday and date on the academy clock, e.g. "Mon, Oct 5". */
export function formatDay(iso: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: ACADEMY_TIME_ZONE, weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
}

/** The academy-clock calendar date of an instant, as "YYYY-MM-DD". */
export function academyDate(iso: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ACADEMY_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/** The academy-clock day and month, e.g. "05/10". */
export function formatDayMonth(iso: string) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "2-digit", month: "2-digit" }).formatToParts(new Date(iso));
  return `${parts.find((part) => part.type === "day")?.value}/${parts.find((part) => part.type === "month")?.value}`;
}

/** Only the academy clock time, e.g. "4:52 PM". */
export function formatClock(iso: string) {
  return timeFormat.format(new Date(iso));
}

/** "Sunday A · First Secondary · Science", "First Secondary · Whole level", or "First Secondary · Science". */
export function sessionAudience(session: {
  audience: "group" | "level" | "program"; groupName: string | null; levelName: string | null; levelId: string; trackName: string | null;
}) {
  return [
    session.audience === "group" ? session.groupName ?? "Group" : null,
    session.levelName ?? session.levelId,
    session.audience === "level" ? "Whole level" : session.trackName,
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

/** A Sunday-to-Saturday week, e.g. "Nov 22 – 28, 2026" or "Nov 29 – Dec 5, 2026". */
export function formatWeek(start: string) {
  const end = shiftDate(start, 6);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })
    .formatRange(new Date(`${start}T12:00:00Z`), new Date(`${end}T12:00:00Z`));
}
