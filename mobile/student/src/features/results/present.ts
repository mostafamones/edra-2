import { ApiError } from "../../api/client.ts";
import type { PublishedResult, ResultItem } from "../../api/results.ts";

export const resultKey = (item: ResultItem) => `${item.academyId}/${item.kind}/${item.id}`;

export function shortDate(date: string, year = false) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC", day: "numeric", month: "short", year: year ? "numeric" : undefined,
  }).format(new Date(`${date}T00:00:00Z`));
}

export function recordDateTime(instant: string, timeZone: string, hour12?: boolean) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: hour12 === false ? "2-digit" : "numeric",
    minute: "2-digit",
    ...(hour12 === undefined ? {} : hour12 ? { hour12: true } : { hourCycle: "h23" }),
  }).format(new Date(instant));
}

export function losesResults(error: unknown) {
  return error instanceof ApiError && (error.kind === "forbidden" || error.kind === "unauthenticated" || error.failure?.status === 404);
}

type Position = Readonly<{ x: number; y: number }>;

/** Plot width before layout: the chart spans the screen inset beside a fixed-width score axis. */
export function initialPlotWidth(windowWidth: number, axisWidth: number, screenInset: number, axisGap: number) {
  return Math.max(0, windowWidth - screenInset * 2 - axisWidth - axisGap);
}

/** Include every official score exactly once, in first-publication time order. */
export function chartData(items: readonly PublishedResult[], width: number, height: number) {
  const series = items.map((item) => ({ at: Date.parse(item.publishedAt), item })).sort((a, b) => a.at - b.at);
  const low = series.reduce((min, { item }) => Math.min(min, item.percentage), 100);
  const high = series.reduce((max, { item }) => Math.max(max, item.percentage), 100);
  const ceiling = Math.ceil(high / 20) * 20;
  const floor = Math.min(ceiling - 40, Math.floor(low / 20) * 20);
  const first = series[0]?.at ?? 0;
  const last = series.at(-1)?.at ?? first;
  const points = series.map(({ at, item }) => ({
    x: last === first ? width / 2 : ((at - first) / (last - first)) * width,
    y: ((ceiling - item.percentage) / (ceiling - floor)) * height,
    date: item.date,
  }));
  return { points, ticks: [ceiling, (ceiling + floor) / 2, floor] };
}

/** Sample a smooth segment with flat joins at its endpoints. The curve stays inside the observed range. */
export function chartSegments(points: readonly Position[]) {
  return points.slice(1).flatMap((end, index) => {
    const start = points[index]!;
    const span = end.x - start.x;
    const steps = Math.max(1, Math.ceil(span / 4));
    let before = start;
    return Array.from({ length: steps }, (_, step) => {
      const t = (step + 1) / steps;
      const after = { x: start.x + span * t, y: start.y + (end.y - start.y) * (t * t * (3 - 2 * t)) };
      const segment = { from: before, to: after };
      before = after;
      return segment;
    });
  });
}
