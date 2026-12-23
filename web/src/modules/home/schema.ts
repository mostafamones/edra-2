import { z } from "zod";

/** The `staff_home` projection shared by the web Home and the bearer `GET /api/v1/academies/{academyId}/home`. */
export const overviewSchema = z.object({
  year: z.number().nullable(), asOf: z.string(), attentionCount: z.number().int().nonnegative(),
  students: z.object({ total: z.number(), online: z.number(), levels: z.array(z.object({ id: z.string(), name: z.string(), total: z.number(), online: z.number() })) }),
  // `level`: the task's level name; `artwork`/`artworkColor`: a lesson task's own or inherited section artwork. All are
  // absent before their migrations and null when the task has none.
  attention: z.array(z.object({ kind: z.enum(["attendance", "review", "assignment"]), id: z.string(), title: z.string(), amount: z.number(), level: z.string().nullable().optional(),
    artwork: z.string().nullable().optional(), artworkColor: z.string().nullable().optional() })),
  today: z.array(z.object({ id: z.string(), title: z.string(), location: z.string().nullable(), startsAt: z.string(), endsAt: z.string() })),
  // Optional until the dashboard migration reaches every database; absent means unknown, never zero.
  attendance: z.array(z.object({ week: z.string(), sessions: z.number(), attended: z.number(), counted: z.number(),
    present: z.number(), late: z.number(), absent: z.number(), excused: z.number(), added: z.number() })).optional(),
  watch: z.array(z.object({ id: z.string(), name: z.string(), level: z.string(), score: z.number(), change: z.number().nullable(), trend: z.array(z.object({ week: z.string(), score: z.number().nullable(), attendance: z.number().nullable(), assignment: z.number().nullable() })) })).optional(),
  assignments: z.array(z.object({ id: z.string(), title: z.string(), at: z.string(), recipients: z.number(), marked: z.number(), average: z.number(), below: z.number(), level: z.string().nullable().optional() })).optional(),
  recent: z.array(z.object({ id: z.string(), title: z.string(), startedAt: z.string(), finalized: z.boolean(), attended: z.number(), counted: z.number() })).optional(),
});
export type Overview = z.infer<typeof overviewSchema>;
export type Week = NonNullable<Overview["attendance"]>[number];
