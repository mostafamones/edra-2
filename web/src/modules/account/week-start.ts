/** The first day of the week on staff calendars and date pickers. */
export type WeekStart = "saturday" | "sunday" | "monday";
export const WEEK_STARTS: readonly WeekStart[] = ["saturday", "sunday", "monday"];
export function parseWeekStart(value: unknown): WeekStart {
  return value === "saturday" || value === "monday" ? value : "sunday";
}
/** As a JavaScript day number (Sunday 0), for date pickers' `weekStartsOn` and calendar grids. */
export const weekStartDay = (value: WeekStart): 0 | 1 | 6 => value === "monday" ? 1 : value === "saturday" ? 6 : 0;
