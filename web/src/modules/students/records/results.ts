import { formatScore } from "@/lib/score";

export type StudentResult = {
  id: string;
  title: string;
  kind: string;
  publication: { total: string; max_score?: string; published_at: string } | null;
};

/** Only announced snapshots of one assessment type can enter the chart. */
export function announcedResults(items: StudentResult[], kind: string) {
  return items.flatMap(item => {
    const result = item.publication;
    if (item.kind !== kind || !result) return [];
    const total = Number(result.total);
    const maximum = Number(result.max_score);
    const timestamp = Date.parse(result.published_at);
    if (!result.total.trim() || !Number.isFinite(total) || !Number.isFinite(maximum) || maximum <= 0 || !Number.isFinite(timestamp)) return [];
    return [{ id: item.id, title: item.title, at: result.published_at, timestamp, percent: total / maximum * 100, score: formatScore(result.total) + " / " + formatScore(result.max_score!) }];
  }).sort((a, b) => a.timestamp - b.timestamp).slice(-8);
}

/** A bounded, compatible series; private and missing marks never enter it. */
export function assessmentSnapshot(items: StudentResult[], kind: string) {
  const points = announcedResults(items, kind).slice(-4);
  return { points, latest: points.at(-1), previous: points.at(-2) };
}

/** Announced trend stats for a single compatible assessment type (up to 8 announced results). */
export function assessmentTrend(items: StudentResult[], kind: string) {
  const points = announcedResults(items, kind);
  const latest = points.at(-1);
  const previous = points.at(-2);
  const average = points.length
    ? Math.round(points.reduce((sum, point) => sum + point.percent, 0) / points.length)
    : null;
  const delta = latest && previous ? Math.round(latest.percent) - Math.round(previous.percent) : null;
  const below = points.filter(point => point.percent < 50).length;
  return { points, latest, previous, average, delta, below };
}
