import "@tanstack/react-start/server-only";

import { z } from "zod";

import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import { withStudentApi } from "@/lib/api/handler";
import { apiError, apiJson, preflight, snakeKeys } from "@/lib/api/http";
import { readMyStudentCards } from "@/modules/students/server";

import { detailSchema, historySchema, periods, projectAttendance } from "./project";

const READ = "GET, OPTIONS";
const query = z.object({
  academy_id: z.guid().optional(),
  period: z.enum(periods).default("30_days"),
  session_id: z.guid().optional(),
  schedule_id: z.guid().optional(),
  starts_at: z.iso.datetime({ offset: true }).optional(),
}).strict().refine(({ academy_id, session_id, schedule_id, starts_at }) =>
  !(session_id && schedule_id) && (!(session_id || schedule_id) || Boolean(academy_id)) && (!starts_at || Boolean(schedule_id)));

export const studentAttendance = {
  GET: (request: Request) => withStudentApi(request, READ, "read", async (context) => {
    const search = [...new URL(request.url).searchParams.entries()];
    if (new Set(search.map(([key]) => key)).size !== search.length) return apiError(context, "INVALID_REQUEST");
    const params = query.safeParse(Object.fromEntries(search));
    if (!params.success) return apiError(context, "INVALID_REQUEST");

    const { academy_id: academyId, period, session_id: sessionId, schedule_id: scheduleId, starts_at: startsAt } = params.data;
    const { db } = context.authority;
    const cards = await readMyStudentCards(db);
    if (!cards) return apiError(context, "SERVICE_UNAVAILABLE");
    const selected = cards.find((card) => card.academy.id === academyId);
    if (academyId && !selected) return apiError(context, "NOT_FOUND");

    if (academyId && (sessionId || scheduleId)) {
      if (selected?.record?.participationType !== "in_person") return apiError(context, "NOT_FOUND");
      const { data, error } = await db.rpc("list_my_student_attendance", {
        p_academy_id: academyId, p_session_id: sessionId, p_schedule_id: scheduleId, p_starts_at: startsAt,
      });
      if (error?.code === "EDRA_SESSION_INACTIVE") return apiError(context, "UNAUTHENTICATED");
      if (error?.message === "student_unavailable" || error?.message === "not_found") return apiError(context, "NOT_FOUND");
      const detail = detailSchema.safeParse(data);
      if (error || !detail.success) return apiError(context, "SERVICE_UNAVAILABLE");
      return apiJson(context, snakeKeys({ academyId, timeZone: ACADEMY_TIME_ZONE, detail: detail.data }));
    }

    const scoped = cards.filter((card) => (!academyId || card.academy.id === academyId) && card.record?.participationType === "in_person");
    const reads = await Promise.all(scoped.map(async ({ academy }) => {
      const { data, error } = await db.rpc("list_my_student_attendance", { p_academy_id: academy.id, p_period: period });
      const parsed = historySchema.safeParse(data);
      if (error?.code === "EDRA_SESSION_INACTIVE") return { state: "unauthenticated" } as const;
      if (error?.message === "student_unavailable") return { state: "unavailable" } as const;
      if (error || !parsed.success) return { state: "failed" } as const;
      return { state: "ok", items: parsed.data.map((item) => ({ ...item, academyId: academy.id })) } as const;
    }));
    if (reads.some((read) => read.state === "unauthenticated")) return apiError(context, "UNAUTHENTICATED");
    if (reads.some((read) => read.state === "failed")) return apiError(context, "SERVICE_UNAVAILABLE");
    if (academyId && reads.some((read) => read.state === "unavailable")) return apiError(context, "NOT_FOUND");
    return apiJson(context, snakeKeys({
      academyId: academyId ?? null,
      timeZone: ACADEMY_TIME_ZONE,
      period,
      ...projectAttendance(reads.flatMap((read) => read.state === "ok" ? read.items : [])),
    }));
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};
