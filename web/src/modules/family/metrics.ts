import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import type { ReportActivity, ReportResult } from "./types";

export const TREND_SIZE = 8;

/**
 * One assessment type's year-to-date figures. Every announced result has equal weight (mean of
 * percentages); the projection already returns each result once, at its latest announced version.
 * The trend is the most recently announced results, oldest first; a correction keeps its place.
 */
export function resultSummary(results: ReportResult[], type: ReportResult["type"]) {
  const items = results.filter(item => item.type === type)
    .sort((a, b) => a.announcedAt.localeCompare(b.announcedAt) || a.id.localeCompare(b.id));
  const average = items.length ? items.reduce((sum, item) => sum + item.percent, 0) / items.length : null;
  const trend = items.slice(-TREND_SIZE);
  const latest = trend.at(-1) ?? null;
  const previous = trend.length > 1 ? trend.at(-2)! : null;
  return { count: items.length, average, trend, latest, change: latest && previous ? latest.percent - previous.percent : null };
}

/** Display-only rounding. */
export const percent = (value: number | null) => value === null ? "—" : `${Math.round(value)}%`;
export const score = (value: number) => Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0$/, "");

const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: ACADEMY_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** Splits Latest activity (newest first) into the most recent academy day's recap and the earlier items. */
export const sameDay = (a: string, b: string) => DAY.format(new Date(a)) === DAY.format(new Date(b));

export function latestRecap(latest: ReportActivity[]) {
  const recap = latest.filter(item => sameDay(item.at, latest[0].at));
  return { day: latest[0]?.at ?? null, recap, earlier: latest.slice(recap.length) };
}
