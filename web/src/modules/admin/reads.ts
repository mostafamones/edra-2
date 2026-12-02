import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const getAdminAccessStatusFn = createServerFn({ method: "GET" })
  .handler(async () => (await import("./reads.server")).readAdminAccessStatus());

export const getAdminLiveUsersFn = createServerFn({ method: "GET" })
  .validator(z.object({ academyId: z.guid().nullable().default(null) }))
  .handler(async ({ data }) => (await import("./reads.server")).readAdminLiveUsers(data));

export const getAdminOverviewFn = createServerFn({ method: "GET" })
  .validator(z.object({
    academyId: z.guid().nullable().default(null),
    days: z.union([z.literal(7), z.literal(30), z.literal(90)]).default(30),
  }))
  .handler(async ({ data }) => (await import("./reads.server")).readAdminOverview(data));

export const getAdminApiHealthFn = createServerFn({ method: "GET" })
  .validator(z.object({
    days: z.union([z.literal(7), z.literal(30), z.literal(90)]).default(7),
    academyScope: z.string().default("all"),
    environment: z.string().max(32).default("all"),
    trafficType: z.enum(["all", "public_api", "server_fn"]).default("all"),
    routeGroup: z.string().max(128).default("all"),
  }))
  .handler(async ({ data }) => (await import("./reads.server")).readAdminApiHealth(data));

export const getAdminCustomersFn = createServerFn({ method: "GET" })
  .validator(z.object({
    search: z.string().max(200).default(""),
    status: z.enum(["all", "prospect", "trial", "active", "paused", "churned"]).default("all"),
    plan: z.enum(["all", "flat_monthly", "per_student_monthly", "combined_monthly", "none", "missing_quantity"]).default("all"),
    limit: z.number().int().min(1).max(100).default(25),
    offset: z.number().int().min(0).default(0),
  }))
  .handler(async ({ data }) => (await import("./reads.server")).readAdminCustomers(data));

export const getAdminCustomerDetailFn = createServerFn({ method: "GET" })
  .validator(z.object({
    academyId: z.guid(),
    asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  }))
  .handler(async ({ data }) => (await import("./reads.server")).readAdminCustomerDetail(data));

export const getAdminAccessRegistryFn = createServerFn({ method: "GET" })
  .handler(async () => (await import("./reads.server")).readAdminAccessRegistry());

export const getAdminReportsFn = createServerFn({ method: "GET" })
  .validator(z.object({
    offset: z.number().int().nonnegative(),
    limit: z.number().int().min(1).max(101),
  }))
  .handler(async ({ data }) => (await import("./reads.server")).readAdminReports(data));
