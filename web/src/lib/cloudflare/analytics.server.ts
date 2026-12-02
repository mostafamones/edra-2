import "@tanstack/react-start/server-only";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";

export type ApiHealthQueryInput = {
  days: 7 | 30 | 90;
  academyScope: "all" | "unattributed" | string;
  environment: string;
  trafficType: "all" | "public_api" | "server_fn";
  routeGroup: string;
};

export type ApiHealthSeriesPoint = {
  date: string;
  requests: number;
  errors4xx: number;
  errors5xx: number;
  errorRate: number;
  p50Ms: number;
  p95Ms: number;
};

export type ApiHealthRouteRow = {
  routeGroup: string;
  trafficType: "public_api" | "server_fn";
  requests: number;
  errors4xx: number;
  errors5xx: number;
  errorRate: number;
  p50Ms: number;
  p95Ms: number;
};

export type WorkerContextMetrics = {
  state: "ok" | "unconfigured" | "unavailable";
  invocations: number;
  errors: number;
  subrequests: number;
  cpuP50Us: number | null;
  cpuP95Us: number | null;
  cpuP99Us: number | null;
  durationP50Ms: number | null;
  durationP95Ms: number | null;
  sampled: boolean;
  note: string | null;
};

export type ApiHealthResult = {
  state: "ok" | "unconfigured" | "unavailable" | "partial";
  sampled: boolean;
  maxSampleInterval: number;
  retentionDays: number;
  truncatedByRetention: boolean;
  note: string | null;
  headline: {
    requestCount: number;
    errors4xx: number;
    errors5xx: number;
    errorRate: number;
    p50Ms: number | null;
    p95Ms: number | null;
    attributedRequests: number;
    unattributedRequests: number;
  };
  previousHeadline: {
    requestCount: number;
    errorRate: number;
    p95Ms: number | null;
  } | null;
  series: ApiHealthSeriesPoint[];
  routes: ApiHealthRouteRow[];
  availableEnvironments: string[];
  availableRouteGroups: string[];
  workerContext: WorkerContextMetrics;
};

const RETENTION_DAYS = 90;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_TOKEN = /^[a-zA-Z0-9._:/-]+$/;

const cairoDateFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: ACADEMY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function cairoDateOf(isoOrDate: string | Date): string {
  return cairoDateFmt.format(typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate);
}

function sqlLiteral(value: string): string {
  if (!SAFE_TOKEN.test(value)) throw new Error("Invalid analytics filter value.");
  return `'${value.replace(/'/g, "''")}'`;
}

function sanitizeDataset(raw: string | undefined): string {
  const val = raw?.trim() || "edra_api_health";
  if (!/^[a-zA-Z0-9_]{1,64}$/.test(val)) throw new Error("Invalid Cloudflare Analytics dataset name.");
  return val;
}

function buildWhereClauses(input: ApiHealthQueryInput, startIso: string, endIso: string): string[] {
  const clauses = [
    `timestamp >= toDateTime('${startIso.slice(0, 19).replace("T", " ")}')`,
    `timestamp < toDateTime('${endIso.slice(0, 19).replace("T", " ")}')`,
  ];
  if (input.academyScope === "unattributed") {
    clauses.push(`index1 = 'unattributed'`);
  } else if (input.academyScope !== "all") {
    if (!UUID.test(input.academyScope)) throw new Error("Invalid academy scope.");
    clauses.push(`index1 = ${sqlLiteral(input.academyScope.toLowerCase())}`);
  }
  if (input.environment && input.environment !== "all") {
    clauses.push(`blob1 = ${sqlLiteral(input.environment.toLowerCase())}`);
  }
  if (input.trafficType !== "all") {
    clauses.push(`blob2 = ${sqlLiteral(input.trafficType)}`);
  }
  if (input.routeGroup && input.routeGroup !== "all") {
    clauses.push(`blob3 = ${sqlLiteral(input.routeGroup)}`);
  }
  return clauses;
}

async function queryAnalyticsEngineSql<T extends Record<string, unknown>>(
  accountId: string,
  apiToken: string,
  sql: string,
  fetchImpl: typeof fetch,
): Promise<T[]> {
  const response = await fetchImpl(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/analytics_engine/sql`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "text/plain",
      },
      body: sql,
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) {
    throw new Error(`Analytics Engine query failed (${response.status}).`);
  }
  const json = (await response.json()) as { data?: T[]; meta?: unknown };
  if (!Array.isArray(json.data)) throw new Error("Unexpected Analytics Engine response shape.");
  return json.data;
}

async function queryWorkerGraphQl(
  accountId: string,
  apiToken: string,
  workerName: string,
  startIso: string,
  endIso: string,
  fetchImpl: typeof fetch,
): Promise<WorkerContextMetrics> {
  try {
    const query = `
      query EdraWorkerMetrics($accountTag: string!, $filter: AccountWorkersInvocationsAdaptiveFilter_InputObject!) {
        viewer {
          accounts(filter: { accountTag: $accountTag }) {
            workersInvocationsAdaptive(limit: 100, filter: $filter) {
              sum { requests errors subrequests }
              quantiles {
                cpuTimeP50
                cpuTimeP95
                cpuTimeP99
                durationP50
                durationP95
              }
              dimensions { datetimeHour }
              avg { sampleInterval }
            }
          }
        }
      }
    `;
    const response = await fetchImpl("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query,
        variables: {
          accountTag: accountId,
          filter: {
            scriptName: workerName,
            datetime_geq: startIso,
            datetime_lt: endIso,
          },
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      return {
        state: "unavailable",
        invocations: 0,
        errors: 0,
        subrequests: 0,
        cpuP50Us: null,
        cpuP95Us: null,
        cpuP99Us: null,
        durationP50Ms: null,
        durationP95Ms: null,
        sampled: false,
        note: `Cloudflare Worker metrics returned HTTP ${response.status}.`,
      };
    }
    const body = (await response.json()) as {
      errors?: Array<{ message?: string }>;
      data?: {
        viewer?: {
          accounts?: Array<{
            workersInvocationsAdaptive?: Array<{
              sum?: { requests?: number; errors?: number; subrequests?: number };
              quantiles?: { cpuTimeP50?: number; cpuTimeP95?: number; cpuTimeP99?: number; durationP50?: number; durationP95?: number };
              avg?: { sampleInterval?: number };
            }>;
          }>;
        };
      };
    };
    if (body.errors?.length) {
      return {
        state: "unavailable",
        invocations: 0,
        errors: 0,
        subrequests: 0,
        cpuP50Us: null,
        cpuP95Us: null,
        cpuP99Us: null,
        durationP50Ms: null,
        durationP95Ms: null,
        sampled: false,
        note: body.errors[0]?.message || "Cloudflare GraphQL query error.",
      };
    }
    const rows = body.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive ?? [];
    if (rows.length === 0) {
      return {
        state: "ok",
        invocations: 0,
        errors: 0,
        subrequests: 0,
        cpuP50Us: null,
        cpuP95Us: null,
        cpuP99Us: null,
        durationP50Ms: null,
        durationP95Ms: null,
        sampled: false,
        note: null,
      };
    }
    let invocations = 0;
    let errors = 0;
    let subrequests = 0;
    let maxSample = 1;
    let cpu50Sum = 0;
    let cpu95Max = 0;
    let cpu99Max = 0;
    let dur50Sum = 0;
    let dur95Max = 0;
    let weightTotal = 0;
    for (const row of rows) {
      const reqs = Number(row.sum?.requests ?? 0);
      invocations += reqs;
      errors += Number(row.sum?.errors ?? 0);
      subrequests += Number(row.sum?.subrequests ?? 0);
      maxSample = Math.max(maxSample, Number(row.avg?.sampleInterval ?? 1));
      if (reqs > 0) {
        weightTotal += reqs;
        cpu50Sum += Number(row.quantiles?.cpuTimeP50 ?? 0) * reqs;
        dur50Sum += Number(row.quantiles?.durationP50 ?? 0) * reqs;
      }
      cpu95Max = Math.max(cpu95Max, Number(row.quantiles?.cpuTimeP95 ?? 0));
      cpu99Max = Math.max(cpu99Max, Number(row.quantiles?.cpuTimeP99 ?? 0));
      dur95Max = Math.max(dur95Max, Number(row.quantiles?.durationP95 ?? 0));
    }
    return {
      state: "ok",
      invocations,
      errors,
      subrequests,
      cpuP50Us: weightTotal > 0 ? Math.round(cpu50Sum / weightTotal) : null,
      cpuP95Us: weightTotal > 0 ? Math.round(cpu95Max) : null,
      cpuP99Us: weightTotal > 0 ? Math.round(cpu99Max) : null,
      // GraphQL workersInvocationsAdaptive duration quantiles are in microseconds/milliseconds depending on schema; keep rounded ms.
      durationP50Ms: weightTotal > 0 ? Math.round(dur50Sum / weightTotal) : null,
      durationP95Ms: weightTotal > 0 ? Math.round(dur95Max) : null,
      sampled: maxSample > 1,
      note: maxSample > 1 ? `Worker-wide GraphQL metrics are sampled (avg interval ${maxSample.toFixed(1)}).` : null,
    };
  } catch {
    return {
      state: "unavailable",
      invocations: 0,
      errors: 0,
      subrequests: 0,
      cpuP50Us: null,
      cpuP95Us: null,
      cpuP99Us: null,
      durationP50Ms: null,
      durationP95Ms: null,
      sampled: false,
      note: "Could not reach Cloudflare GraphQL Analytics API.",
    };
  }
}

export async function queryCloudflareApiHealth(
  input: ApiHealthQueryInput,
  options?: { env?: NodeJS.ProcessEnv; fetch?: typeof fetch; now?: Date },
): Promise<ApiHealthResult> {
  const envVars = options?.env ?? process.env;
  const fetchImpl = options?.fetch ?? fetch;
  const accountId = envVars.CLOUDFLARE_ACCOUNT_ID?.trim();
  const apiToken = envVars.CLOUDFLARE_API_TOKEN?.trim();
  const workerName = envVars.CLOUDFLARE_WORKER_NAME?.trim() || "edra";

  const now = options?.now ?? new Date();
  const endIso = now.toISOString();
  const startMs = now.getTime() - input.days * 86_400_000;
  const prevStartMs = startMs - input.days * 86_400_000;
  const startIso = new Date(startMs).toISOString();
  const prevStartIso = new Date(prevStartMs).toISOString();

  const emptyResult = (
    state: ApiHealthResult["state"],
    note: string | null,
    workerContext: WorkerContextMetrics,
  ): ApiHealthResult => ({
    state,
    sampled: false,
    maxSampleInterval: 1,
    retentionDays: RETENTION_DAYS,
    truncatedByRetention: input.days >= RETENTION_DAYS,
    note,
    headline: {
      requestCount: 0,
      errors4xx: 0,
      errors5xx: 0,
      errorRate: 0,
      p50Ms: null,
      p95Ms: null,
      attributedRequests: 0,
      unattributedRequests: 0,
    },
    previousHeadline: null,
    series: [],
    routes: [],
    availableEnvironments: [],
    availableRouteGroups: [],
    workerContext,
  });

  if (!accountId || !apiToken) {
    return emptyResult(
      "unconfigured",
      "Cloudflare analytics credentials are not configured on this server.",
      {
        state: "unconfigured",
        invocations: 0,
        errors: 0,
        subrequests: 0,
        cpuP50Us: null,
        cpuP95Us: null,
        cpuP99Us: null,
        durationP50Ms: null,
        durationP95Ms: null,
        sampled: false,
        note: "Cloudflare analytics credentials are not configured.",
      },
    );
  }

  const dataset = sanitizeDataset(envVars.CLOUDFLARE_ANALYTICS_DATASET);
  const where = buildWhereClauses(input, startIso, endIso).join(" AND ");
  const prevWhere = buildWhereClauses(input, prevStartIso, startIso).join(" AND ");

  const headlineSql = `
    SELECT
      SUM(_sample_interval) AS request_count,
      SUM(if(blob5 = '4xx', _sample_interval, 0)) AS errors_4xx,
      SUM(if(blob5 = '5xx', _sample_interval, 0)) AS errors_5xx,
      SUM(if(index1 != 'unattributed', _sample_interval, 0)) AS attributed_requests,
      SUM(if(index1 = 'unattributed', _sample_interval, 0)) AS unattributed_requests,
      quantileExactWeighted(0.50)(toUInt32(double2), toUInt64(_sample_interval)) AS p50_ms,
      quantileExactWeighted(0.95)(toUInt32(double2), toUInt64(_sample_interval)) AS p95_ms,
      MAX(_sample_interval) AS max_sample_interval
    FROM ${dataset}
    WHERE ${where}
  `;

  const prevSql = `
    SELECT
      SUM(_sample_interval) AS request_count,
      SUM(if(blob5 IN ('4xx', '5xx'), _sample_interval, 0)) AS error_count,
      quantileExactWeighted(0.95)(toUInt32(double2), toUInt64(_sample_interval)) AS p95_ms
    FROM ${dataset}
    WHERE ${prevWhere}
  `;

  // Query UTC hourly buckets and roll up into Africa/Cairo reporting dates in TypeScript for exact DST alignment.
  const seriesSql = `
    SELECT
      formatDateTime(toStartOfHour(timestamp), '%Y-%m-%dT%H:00:00Z') AS bucket,
      SUM(_sample_interval) AS request_count,
      SUM(if(blob5 = '4xx', _sample_interval, 0)) AS errors_4xx,
      SUM(if(blob5 = '5xx', _sample_interval, 0)) AS errors_5xx,
      quantileExactWeighted(0.50)(toUInt32(double2), toUInt64(_sample_interval)) AS p50_ms,
      quantileExactWeighted(0.95)(toUInt32(double2), toUInt64(_sample_interval)) AS p95_ms
    FROM ${dataset}
    WHERE ${where}
    GROUP BY bucket
    ORDER BY bucket ASC
    LIMIT 2500
  `;

  const routesSql = `
    SELECT
      blob3 AS route_group,
      blob2 AS traffic_type,
      SUM(_sample_interval) AS request_count,
      SUM(if(blob5 = '4xx', _sample_interval, 0)) AS errors_4xx,
      SUM(if(blob5 = '5xx', _sample_interval, 0)) AS errors_5xx,
      quantileExactWeighted(0.50)(toUInt32(double2), toUInt64(_sample_interval)) AS p50_ms,
      quantileExactWeighted(0.95)(toUInt32(double2), toUInt64(_sample_interval)) AS p95_ms
    FROM ${dataset}
    WHERE ${where}
    GROUP BY route_group, traffic_type
    ORDER BY request_count DESC
    LIMIT 100
  `;

  const facetsSql = `
    SELECT DISTINCT blob1 AS environment, blob3 AS route_group
    FROM ${dataset}
    WHERE timestamp >= toDateTime('${startIso.slice(0, 19).replace("T", " ")}')
    LIMIT 200
  `;

  const workerPromise = queryWorkerGraphQl(accountId, apiToken, workerName, startIso, endIso, fetchImpl);

  try {
    const [headlineRows, prevRows, seriesRows, routeRows, facetRows, workerContext] = await Promise.all([
      queryAnalyticsEngineSql<Record<string, unknown>>(accountId, apiToken, headlineSql, fetchImpl),
      queryAnalyticsEngineSql<Record<string, unknown>>(accountId, apiToken, prevSql, fetchImpl).catch(() => []),
      queryAnalyticsEngineSql<Record<string, unknown>>(accountId, apiToken, seriesSql, fetchImpl),
      queryAnalyticsEngineSql<Record<string, unknown>>(accountId, apiToken, routesSql, fetchImpl),
      queryAnalyticsEngineSql<Record<string, unknown>>(accountId, apiToken, facetsSql, fetchImpl).catch(() => []),
      workerPromise,
    ]);

    const h = headlineRows[0] ?? {};
    const requestCount = Math.round(Number(h.request_count ?? 0));
    const errors4xx = Math.round(Number(h.errors_4xx ?? 0));
    const errors5xx = Math.round(Number(h.errors_5xx ?? 0));
    const errorTotal = errors4xx + errors5xx;
    const maxSampleInterval = Math.max(1, Math.round(Number(h.max_sample_interval ?? 1)));
    const sampled = maxSampleInterval > 1 || workerContext.sampled;

    const p = prevRows[0];
    const prevReq = p ? Math.round(Number(p.request_count ?? 0)) : 0;
    const prevErr = p ? Math.round(Number(p.error_count ?? 0)) : 0;
    const previousHeadline = p ? {
      requestCount: prevReq,
      errorRate: prevReq > 0 ? Math.round((prevErr / prevReq) * 10000) / 100 : 0,
      p95Ms: prevReq > 0 && p.p95_ms !== null && p.p95_ms !== undefined ? Math.round(Number(p.p95_ms)) : null,
    } : null;

    // Aggregate hourly UTC buckets into Cairo reporting days.
    const dayMap = new Map<string, { req: number; e4: number; e5: number; p50Sum: number; p95Max: number }>();
    for (let offset = input.days - 1; offset >= 0; offset--) {
      const dateStr = cairoDateOf(new Date(now.getTime() - offset * 86_400_000));
      dayMap.set(dateStr, { req: 0, e4: 0, e5: 0, p50Sum: 0, p95Max: 0 });
    }
    for (const row of seriesRows) {
      const bucket = typeof row.bucket === "string" ? row.bucket : null;
      if (!bucket) continue;
      const dateStr = cairoDateOf(bucket);
      const entry = dayMap.get(dateStr) ?? { req: 0, e4: 0, e5: 0, p50Sum: 0, p95Max: 0 };
      const req = Math.round(Number(row.request_count ?? 0));
      entry.req += req;
      entry.e4 += Math.round(Number(row.errors_4xx ?? 0));
      entry.e5 += Math.round(Number(row.errors_5xx ?? 0));
      entry.p50Sum += Number(row.p50_ms ?? 0) * req;
      entry.p95Max = Math.max(entry.p95Max, Number(row.p95_ms ?? 0));
      dayMap.set(dateStr, entry);
    }

    const series: ApiHealthSeriesPoint[] = [...dayMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, val]) => ({
        date,
        requests: val.req,
        errors4xx: val.e4,
        errors5xx: val.e5,
        errorRate: val.req > 0 ? Math.round(((val.e4 + val.e5) / val.req) * 10000) / 100 : 0,
        p50Ms: val.req > 0 ? Math.round(val.p50Sum / val.req) : 0,
        p95Ms: val.req > 0 ? Math.round(val.p95Max) : 0,
      }));

    const routes: ApiHealthRouteRow[] = routeRows.map((row) => {
      const req = Math.round(Number(row.request_count ?? 0));
      const e4 = Math.round(Number(row.errors_4xx ?? 0));
      const e5 = Math.round(Number(row.errors_5xx ?? 0));
      return {
        routeGroup: String(row.route_group || "/api/other"),
        trafficType: row.traffic_type === "server_fn" ? "server_fn" : "public_api",
        requests: req,
        errors4xx: e4,
        errors5xx: e5,
        errorRate: req > 0 ? Math.round(((e4 + e5) / req) * 10000) / 100 : 0,
        p50Ms: Math.round(Number(row.p50_ms ?? 0)),
        p95Ms: Math.round(Number(row.p95_ms ?? 0)),
      };
    });

    const availableEnvironments = [...new Set(facetRows.map((r) => String(r.environment || "")).filter(Boolean))].sort();
    const availableRouteGroups = [...new Set(facetRows.map((r) => String(r.route_group || "")).filter(Boolean))].sort();

    const truncatedByRetention = input.days >= RETENTION_DAYS;
    const partial = workerContext.state === "unavailable" || truncatedByRetention;
    const notes: string[] = [];
    if (maxSampleInterval > 1) notes.push(`Analytics Engine results are sampled (max interval 1:${maxSampleInterval}).`);
    if (truncatedByRetention) notes.push(`Analytics Engine retains up to ${RETENTION_DAYS} days; comparison prior to ${RETENTION_DAYS} days may be incomplete.`);
    if (workerContext.state === "unavailable") notes.push(workerContext.note || "Cloudflare Worker-wide metrics are currently unavailable.");

    return {
      state: partial ? "partial" : "ok",
      sampled,
      maxSampleInterval,
      retentionDays: RETENTION_DAYS,
      truncatedByRetention,
      note: notes.length ? notes.join(" ") : null,
      headline: {
        requestCount,
        errors4xx,
        errors5xx,
        errorRate: requestCount > 0 ? Math.round((errorTotal / requestCount) * 10000) / 100 : 0,
        p50Ms: requestCount > 0 && h.p50_ms !== null && h.p50_ms !== undefined ? Math.round(Number(h.p50_ms)) : null,
        p95Ms: requestCount > 0 && h.p95_ms !== null && h.p95_ms !== undefined ? Math.round(Number(h.p95_ms)) : null,
        attributedRequests: Math.round(Number(h.attributed_requests ?? 0)),
        unattributedRequests: Math.round(Number(h.unattributed_requests ?? 0)),
      },
      previousHeadline,
      series,
      routes,
      availableEnvironments,
      availableRouteGroups,
      workerContext,
    };
  } catch (error) {
    const workerContext = await workerPromise;
    return emptyResult(
      "unavailable",
      error instanceof Error ? error.message : "Cloudflare Analytics Engine is currently unavailable.",
      workerContext,
    );
  }
}
