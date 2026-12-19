import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withStudentApi } from "@/lib/api/handler";
import { apiError, apiJson, preflight, snakeKeys } from "@/lib/api/http";

import { periods, projectResults, resultKinds, snapshotSchema } from "./project";

const READ = "GET, OPTIONS";
const query = z.object({
  academy_id: z.guid().optional(),
  period: z.enum(periods).default("30_days"),
  kind: z.enum(resultKinds).optional(),
}).strict();

export const results = {
  GET: (request: Request) => withStudentApi(request, READ, "read", async (context) => {
    const values = [...new URL(request.url).searchParams.entries()];
    if (new Set(values.map(([key]) => key)).size !== values.length) return apiError(context, "INVALID_REQUEST");
    const params = query.safeParse(Object.fromEntries(values));
    if (!params.success) return apiError(context, "INVALID_REQUEST");
    const { academy_id, period, kind } = params.data;

    const { data, error } = await context.authority.db.rpc("list_my_student_results", academy_id ? { p_academy_id: academy_id } : {});
    if (error?.code === "EDRA_SESSION_INACTIVE" || error?.message === "student_unavailable") return apiError(context, "UNAUTHENTICATED");
    if (error?.message === "academy_not_found") return apiError(context, "NOT_FOUND");
    if (error) return apiError(context, "SERVICE_UNAVAILABLE");
    const snapshot = snapshotSchema.safeParse(data);
    if (!snapshot.success) return apiError(context, "SERVICE_UNAVAILABLE");
    return apiJson(context, snakeKeys(projectResults(snapshot.data, academy_id ?? null, period, kind ?? null)));
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};
