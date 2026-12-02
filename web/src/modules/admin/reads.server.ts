import "@tanstack/react-start/server-only";
import { z } from "zod";
import { queryCloudflareApiHealth } from "@/lib/cloudflare/analytics.server";
import { setTelemetryRouteGroup } from "@/lib/server/request";
import { isAdminAuthError, requireAdminRead } from "./auth.server";
import {
  adminAccessListSchema,
  adminCustomerDetailSchema,
  adminCustomerListSchema,
  adminLiveUsersSchema,
  adminOverviewSchema,
  adminOverviewSeriesSchema,
  adminAcademyActivitySchema,
  type AdminAccessContext,
  type AdminApiHealthData,
} from "./types";

const overviewInputSchema = z.object({
  academyId: z.guid().nullable().default(null),
});

const liveUsersInputSchema = z.object({
  academyId: z.guid().nullable().default(null),
});

const apiHealthInputSchema = z.object({
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]).default(7),
  academyScope: z.string().default("all"),
  environment: z.string().max(32).default("all"),
  trafficType: z.enum(["all", "public_api", "server_fn"]).default("all"),
  routeGroup: z.string().max(128).default("all"),
});

const customerListInputSchema = z.object({
  search: z.string().max(200).default(""),
  status: z.enum(["all", "prospect", "trial", "active", "paused", "churned"]).default("all"),
  plan: z.enum(["all", "flat_monthly", "per_student_monthly", "combined_monthly", "none", "missing_quantity"]).default("all"),
  limit: z.number().int().min(1).max(100).default(25),
  offset: z.number().int().min(0).default(0),
});

const customerDetailInputSchema = z.object({
  academyId: z.guid(),
  asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
});

export async function readAdminAccessStatus(): Promise<AdminAccessContext> {
  setTelemetryRouteGroup("admin.access-status");
  try {
    const { access } = await requireAdminRead();
    return access;
  } catch {
    return { authorized: false };
  }
}

export async function readAdminLiveUsers(value: unknown) {
  setTelemetryRouteGroup("admin.live-users");
  const input = liveUsersInputSchema.parse(value ?? {});
  const { db } = await requireAdminRead();
  const { data, error } = await db.rpc("admin_live_users", {
    p_academy_id: input.academyId ?? undefined,
  });
  if (error) throw new Error(error.message.includes("not_found") ? "Academy not found." : "Couldn’t load live users.");
  return adminLiveUsersSchema.parse(data);
}

export async function readAdminOverview(value: unknown) {
  setTelemetryRouteGroup("admin.overview");
  const input = overviewInputSchema.parse(value ?? {});
  const { db } = await requireAdminRead();

  // One 90-day read plus the series; the browser derives every range from it without refetching.
  const [rpcRes, seriesRes, activityRes, apiHealth] = await Promise.all([
    db.rpc("admin_overview", {
      p_academy_id: input.academyId ?? undefined,
      p_days: 90,
    }),
    db.rpc("admin_overview_series", { p_academy_id: input.academyId ?? undefined }),
    input.academyId ? null : db.rpc("admin_academy_activity"),
    queryCloudflareApiHealth({
      days: 7,
      academyScope: input.academyId ?? "all",
      environment: "all",
      trafficType: "all",
      routeGroup: "all",
    }).catch(() => null),
  ]);

  const failed = rpcRes.error ?? seriesRes.error ?? activityRes?.error;
  if (failed) {
    throw new Error(failed.message.includes("not_found") ? "Academy not found." : "Couldn’t load platform overview.");
  }
  const overview = { ...adminOverviewSchema.parse(rpcRes.data), series: adminOverviewSeriesSchema.parse(seriesRes.data),
    academyActivity: activityRes ? adminAcademyActivitySchema.parse(activityRes.data) : null,
  };

  // Surface a 5xx server error spike in Overview attention when Cloudflare telemetry detects one.
  if (apiHealth && (apiHealth.state === "ok" || apiHealth.state === "partial")) {
    const reqs = apiHealth.headline.requestCount;
    const errors5xx = apiHealth.headline.errors5xx;
    const rate5xx = reqs > 0 ? (errors5xx / reqs) * 100 : 0;
    if (errors5xx >= 5 && rate5xx >= 2) {
      overview.attention.unshift({
        kind: "api_error_spike",
        academyId: input.academyId,
        academyName: null,
        detail: `${errors5xx} server errors (${rate5xx.toFixed(1)}% 5xx across ${reqs.toLocaleString("en-US")} requests)`,
      });
    }
  }

  return overview;
}

export async function readAdminApiHealth(value: unknown): Promise<AdminApiHealthData> {
  setTelemetryRouteGroup("admin.api-health");
  const input = apiHealthInputSchema.parse(value ?? {});
  const { db } = await requireAdminRead();

  const [overviewRes, analytics] = await Promise.all([
    db.rpc("admin_overview", { p_days: 7 }),
    queryCloudflareApiHealth(input),
  ]);

  const academiesList = overviewRes.data
    ? z.object({ academiesList: z.array(z.object({ id: z.guid(), name: z.string(), slug: z.string() })) }).parse(overviewRes.data).academiesList
    : [];

  return { ...analytics, academiesList };
}

export async function readAdminCustomers(value: unknown) {
  setTelemetryRouteGroup("admin.customers.list");
  const input = customerListInputSchema.parse(value ?? {});
  const { db } = await requireAdminRead();
  const { data, error } = await db.rpc("admin_list_customers", {
    p_search: input.search,
    p_status: input.status,
    p_plan: input.plan,
    p_limit: input.limit,
    p_offset: input.offset,
  });
  if (error) throw new Error("Couldn’t load customers.");
  return adminCustomerListSchema.parse(data);
}

export async function readAdminCustomerDetail(value: unknown) {
  setTelemetryRouteGroup("admin.customers.detail");
  const input = customerDetailInputSchema.parse(value ?? {});
  const { db } = await requireAdminRead();
  const { data, error } = await db.rpc("admin_get_customer", {
    p_academy_id: input.academyId,
    p_as_of_date: input.asOfDate ?? undefined,
  });
  if (error) {
    throw new Error(error.message.includes("not_found") ? "Customer academy not found." : "Couldn’t load customer record.");
  }
  return adminCustomerDetailSchema.parse(data);
}

export async function readAdminAccessRegistry() {
  setTelemetryRouteGroup("admin.access.list");
  const { db } = await requireAdminRead();
  const { data, error } = await db.rpc("admin_list_access");
  if (error) throw new Error("Couldn’t load platform access registry.");
  return adminAccessListSchema.parse(data);
}

export async function readAdminReports({ offset, limit }: { offset: number; limit: number }) {
  setTelemetryRouteGroup("admin.reports");
  try {
    const { db } = await requireAdminRead();
    const { data, error } = await db.rpc("admin_alert_reports", { p_limit: limit, p_offset: offset });
    if (error?.message === "forbidden") return { status: "denied" as const };
    if (error) throw new Error("Couldn’t load reports.");
    return { status: "ok" as const, rows: data };
  } catch (error) {
    if (isAdminAuthError(error) && (error.code === "forbidden" || error.code === "unauthenticated")) {
      return { status: "denied" as const };
    }
    throw error;
  }
}
