import { describe, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start/server-only", () => ({}));

import { queryCloudflareApiHealth } from "./analytics.server";

const baseInput = {
  days: 7 as const,
  academyScope: "all" as const,
  environment: "all",
  trafficType: "all" as const,
  routeGroup: "all",
};

describe("Cloudflare Analytics adapter", () => {
  it("reports unconfigured distinctly from zero when credentials are missing", async () => {
    const res = await queryCloudflareApiHealth(baseInput, { env: {} as NodeJS.ProcessEnv });
    expect(res.state).toBe("unconfigured");
    expect(res.workerContext.state).toBe("unconfigured");
  });

  it("reports unavailable when Cloudflare Analytics Engine fails without inventing zeroes", async () => {
    const fetchMock = vi.fn(async () => new Response("down", { status: 503 }));
    const res = await queryCloudflareApiHealth(baseInput, {
      env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok" } as NodeJS.ProcessEnv,
      fetch: fetchMock,
    });
    expect(res.state).toBe("unavailable");
    expect(res.workerContext.state).toBe("unavailable");
  });

  it("aggregates Analytics Engine metrics, flags sampling, and keeps Worker-wide context", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      if (target.includes("analytics_engine/sql")) {
        const sql = String(init?.body ?? "");
        if (sql.includes("AS max_sample_interval")) {
          return Response.json({
            data: [{
              request_count: 1000,
              errors_4xx: 20,
              errors_5xx: 5,
              attributed_requests: 700,
              unattributed_requests: 300,
              p50_ms: 18,
              p95_ms: 85,
              max_sample_interval: 10,
            }],
          });
        }
        if (sql.includes("AS error_count")) {
          return Response.json({ data: [{ request_count: 800, error_count: 16, p95_ms: 70 }] });
        }
        if (sql.includes("AS bucket")) {
          return Response.json({
            data: [{ bucket: "2026-12-02T10:00:00Z", request_count: 1000, errors_4xx: 20, errors_5xx: 5, p50_ms: 18, p95_ms: 85 }],
          });
        }
        if (sql.includes("GROUP BY route_group")) {
          return Response.json({
            data: [{ route_group: "/api/v1/sessions/:id/attendance", traffic_type: "public_api", request_count: 1000, errors_4xx: 20, errors_5xx: 5, p50_ms: 18, p95_ms: 85 }],
          });
        }
        return Response.json({ data: [{ environment: "production", route_group: "/api/v1/sessions/:id/attendance" }] });
      }
      return Response.json({
        data: {
          viewer: {
            accounts: [{
              workersInvocationsAdaptive: [{
                sum: { requests: 1500, errors: 5, subrequests: 2200 },
                quantiles: { cpuTimeP50: 900, cpuTimeP95: 4200, cpuTimeP99: 8100, durationP50: 15, durationP95: 80 },
                avg: { sampleInterval: 1 },
              }],
            }],
          },
        },
      });
    });

    const res = await queryCloudflareApiHealth(baseInput, {
      env: { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok" } as NodeJS.ProcessEnv,
      fetch: fetchMock,
      now: new Date("2026-12-02T12:00:00Z"),
    });
    expect(res.state).toBe("ok");
    expect(res.sampled).toBe(true);
    expect(res.maxSampleInterval).toBe(10);
    expect(res.headline).toMatchObject({
      requestCount: 1000,
      errors4xx: 20,
      errors5xx: 5,
      errorRate: 2.5,
      p50Ms: 18,
      p95Ms: 85,
      attributedRequests: 700,
      unattributedRequests: 300,
    });
    expect(res.routes).toHaveLength(1);
    expect(res.routes[0].routeGroup).toBe("/api/v1/sessions/:id/attendance");
    expect(res.workerContext).toMatchObject({ state: "ok", invocations: 1500, errors: 5, cpuP95Us: 4200 });
  });
});
