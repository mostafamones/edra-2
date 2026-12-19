import { z } from "zod";

import { ACADEMY_TIME_ZONE, academyDateTime } from "@/lib/academy-time";
import { shiftDay } from "@/modules/calendar/events";

export const periods = ["30_days", "90_days", "academic_year"] as const;
export const resultKinds = ["assignment", "exam"] as const;
type Period = (typeof periods)[number];
type ResultKind = (typeof resultKinds)[number];

const day = z.iso.date();
const time = z.iso.datetime({ offset: true });
const decimal = z.string().regex(/^\d+(?:\.\d{1,2})?$/);
const base = {
  id: z.guid(),
  academyId: z.guid(),
  title: z.string(),
  kind: z.enum(resultKinds),
  openWork: z.boolean(),
  review: z.enum(["not_applicable", "unavailable", "locked", "released"]),
};
export const snapshotSchema = z.object({
  today: day,
  academies: z.array(z.object({
    id: z.guid(),
    name: z.string(),
    access: z.enum(["active", "suspended", "not_started", "no_current_year"]),
    startsOn: day.nullable(),
  })),
  items: z.array(z.discriminatedUnion("status", [
    z.object({
      ...base,
      status: z.literal("published"),
      submittedAt: time.nullable(),
      publishedAt: time,
      correctedAt: time.nullable(),
      total: decimal,
      maxScore: decimal.refine((value) => Number(value) > 0),
      feedback: z.string().nullable(),
    }),
    z.object({ ...base, status: z.literal("pending"), submittedAt: time }),
  ])),
});

/**
 * Project one authorized snapshot. Use first publication as the result date and the latest official
 * snapshot for the score. Weight each result equally, including exams and assignments with different
 * maxima. Pending work is dated by submission and never contributes to the graph or average.
 */
export function projectResults(raw: z.infer<typeof snapshotSchema>, academyId: string | null, period: Period, kind: ResultKind | null) {
  const starts = raw.academies.flatMap((academy) => academy.startsOn ? [academy.startsOn] : []).sort();
  const limit = period === "academic_year" ? null : shiftDay(raw.today, period === "30_days" ? -29 : -89);
  const items = raw.items.flatMap((item) => {
    const at = item.status === "published" ? item.publishedAt : item.submittedAt;
    const date = academyDateTime(at).date;
    if ((kind && kind !== item.kind) || (limit && date < limit) || date > raw.today) return [];
    return [{ ...item, date, percentage: item.status === "published" ? Number(item.total) / Number(item.maxScore) * 100 : null }];
  }).sort((a, b) => Date.parse(b.status === "published" ? b.publishedAt : b.submittedAt) - Date.parse(a.status === "published" ? a.publishedAt : a.submittedAt)
    || a.academyId.localeCompare(b.academyId) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));

  const scores = items.flatMap((item) => item.percentage === null ? [] : [item.percentage]);
  const average = scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null;
  const from = limit ?? [starts[0], items.at(-1)?.date].filter((date): date is string => !!date && date <= raw.today).sort()[0] ?? null;
  return {
    scope: { academyId, period, kind },
    timeZone: ACADEMY_TIME_ZONE,
    window: { from, through: raw.today },
    academies: raw.academies.map(({ id, name, access }) => ({ id, name, access })),
    summary: { count: scores.length, averagePercent: average === null ? null : Math.round(average) },
    items,
  };
}
