import { z } from "zod";

const attendanceStatus = z.enum(["present", "late", "absent", "excused"]);
export type ReportAttendanceStatus = z.infer<typeof attendanceStatus>;

const result = z.object({
  type: z.enum(["assignment", "exam"]),
  id: z.string(),
  title: z.string(),
  score: z.number(),
  maxScore: z.number(),
  percent: z.number(),
  announcedAt: z.string(),
  updatedAt: z.string(),
  corrected: z.boolean(),
  previousScore: z.number().nullable(),
});
export type ReportResult = z.infer<typeof result>;

const historyRow = z.object({
  sessionId: z.string(),
  title: z.string(),
  startedAt: z.string(),
  status: attendanceStatus,
  mandatory: z.boolean(),
  recovered: z.boolean(),
});
export type ReportAttendanceRow = z.infer<typeof historyRow>;
export const attendancePageSchema = z.object({ items: z.array(historyRow) });

const latest = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("attendance"), at: z.string(), id: z.string(), title: z.string(), date: z.string(), status: attendanceStatus, mandatory: z.boolean() }),
  z.object({ kind: z.literal("recovery"), at: z.string(), id: z.string(), title: z.string(), date: z.string(), units: z.number() }),
  result.extend({ kind: z.literal("result"), at: z.string() }),
]);
export type ReportActivity = z.infer<typeof latest>;

export const parentReportSchema = z.object({
  student: z.object({ name: z.string(), participation: z.enum(["in_person", "online_only"]) }),
  academy: z.object({ name: z.string() }),
  year: z.object({ startYear: z.number(), closed: z.boolean() }),
  latest: z.array(latest),
  attendance: z.object({
    present: z.number(), late: z.number(), absent: z.number(), excused: z.number(),
    rate: z.number().nullable(),
    recoveries: z.number(),
    weeks: z.array(z.object({ weekStart: z.string(), attended: z.number(), absent: z.number() })),
    history: z.array(historyRow),
  }).nullable(),
  results: z.array(result),
  learning: z.object({
    total: z.number(),
    completed: z.number(),
    units: z.array(z.object({
      id: z.string(), title: z.string().nullable(), access: z.enum(["locked", "active", "expired", "revoked"]),
      completedItems: z.number(), totalItems: z.number(),
    })),
  }),
});
export type ParentReport = z.infer<typeof parentReportSchema>;

/** Public reads never say why a link failed. */
export type PublicReport = { ok: true; report: ParentReport } | { ok: false; reason: "unavailable" | "error" };
export type ReportPage = { ok: true; items: ReportAttendanceRow[] } | { ok: false; reason: "unavailable" | "error" };

export const linkStateSchema = z.object({
  link: z.object({ token: z.string(), createdAt: z.string() }).nullable(),
  available: z.boolean(),
});
export type ReportLinkState = { link: { url: string; createdAt: string } | null; available: boolean };

export const consentSchema = z.object({ phone: z.string(), optedIn: z.boolean(), optedInAt: z.string().nullable() });
export type ParentConsent = z.infer<typeof consentSchema>;

export type FamilyFailure = { ok: false; code: string; message: string };
export type FamilyResult<T> = { ok: true; data: T } | FamilyFailure;

export const isReportToken = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
