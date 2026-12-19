import { z } from "zod";

export const periods = ["30_days", "90_days", "academic_year"] as const;
export type AttendancePeriod = typeof periods[number];
const status = z.enum(["present", "late", "absent", "excused"]);
const instant = z.iso.datetime({ offset: true });
const session = z.object({ sessionId: z.guid(), title: z.string(), startsAt: instant, status });
export const historySchema = session.extend({
  mandatory: z.boolean(),
  expected: z.boolean(),
  replacementFor: z.array(instant),
  madeUp: z.boolean(),
}).array();

const detail = z.object({
  title: z.string(),
  startsAt: instant,
  endsAt: instant.nullable(),
  location: z.string().nullable(),
  mandatory: z.boolean(),
  related: session.extend({ relationship: z.enum(["original", "replacement"]) }).array(),
  materials: z.object({
    title: z.string(),
    madeUp: z.boolean(),
    lesson: z.object({ id: z.guid(), title: z.string(), unitId: z.guid().nullable() }).nullable(),
  }).array(),
});
export const detailSchema = z.discriminatedUnion("state", [
  detail.extend({ state: z.literal("planned"), sessionId: z.null(), scheduleId: z.guid(), status: z.null() }),
  detail.extend({ state: z.enum(["live", "ended"]), sessionId: z.guid(), scheduleId: z.null(), status: status.nullable() }),
]);

export type AttendanceRow = z.infer<typeof historySchema>[number] & { academyId: string };

export function projectAttendance(rows: AttendanceRow[]) {
  const counts = { present: 0, late: 0, absent: 0, excused: 0 };
  let attended = 0;
  let expected = 0;
  for (const row of rows) {
    counts[row.status]++;
    if (!row.mandatory || !row.expected || row.status === "excused") continue;
    expected++;
    if (row.status === "present" || row.status === "late") attended++;
  }
  return {
    items: rows.toSorted((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt) || a.sessionId.localeCompare(b.sessionId)),
    summary: { attended, expected, rate: expected ? Math.round(100 * attended / expected) : null, counts },
  };
}
