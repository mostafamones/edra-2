import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import type { AdminOverview } from "../../types";

export type Range = "24h" | "7d" | "30d" | "90d";
export type Metric = "sessions" | "hoursWatched" | "accounts" | "studentRecords" | "academies" | "assessments";
export type Point = { label: string; date: string; sessions: number; accounts: number; studentRecords: number; academies: number; assessments: number; hoursWatched: number | null };

export const RANGE_OPTIONS: { value: Range; label: string }[] = [
  { value: "24h", label: "24h" },
  { value: "7d", label: "7d" },
  { value: "30d", label: "30d" },
  { value: "90d", label: "90d" },
];
const RANGE_DAYS = { "7d": 7, "30d": 30, "90d": 90 } as const;
/** The per-window key the series and academy activity RPCs use for each range. */
export const WINDOW_KEY = { "24h": "d1", "7d": "d7", "30d": "d30", "90d": "d90" } as const;

export const TONES = {
  up: "text-emerald-700 dark:text-emerald-400",
  down: "text-destructive",
  flat: "text-muted-foreground",
} as const;

export const signed = (delta: number, suffix = "") => `${delta > 0 ? "+" : ""}${delta}${suffix}`;
export const toneOf = (delta: number): keyof typeof TONES => (delta > 0 ? "up" : delta < 0 ? "down" : "flat");
export const total = (points: Point[], key: Metric) => points.reduce((sum, point) => sum + (point[key] ?? 0), 0);
export const hours = (value: number) => Math.round(value * 10) / 10;

const shortDayFmt = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short" });
const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, hour: "2-digit", minute: "2-digit" });

export function formatShortDay(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return shortDayFmt.format(new Date(Date.UTC(y, m - 1, d, 12, 0)));
}

/** The selected window and the one before it, cut from the single 180-day/48-hour fetch. */
export function windows(series: AdminOverview["series"], range: Range): { current: Point[]; previous: Point[] } {
  if (range === "24h") {
    // Playback is stored per Cairo day, so hourly points carry no hours watched.
    const hourly = series.hourly.map((row) => ({ ...row, date: row.hour, label: hourFmt.format(new Date(row.hour)), hoursWatched: null }));
    return { current: hourly.slice(-24), previous: hourly.slice(-48, -24) };
  }
  const days = RANGE_DAYS[range];
  const daily = series.daily.map((row) => ({ ...row, label: formatShortDay(row.date) }));
  return { current: daily.slice(-days), previous: daily.slice(-2 * days, -days) };
}
