import { describe, expect, it, vi } from "vitest";
vi.mock("@tanstack/react-start/server-only", () => ({}));
const mockEnv = vi.hoisted(() => ({ EDRA_ANALYTICS: undefined as undefined | { writeDataPoint: ReturnType<typeof vi.fn> } }));
vi.mock("cloudflare:workers", () => ({ env: mockEnv, waitUntil: vi.fn() }));

import { classifyTelemetryTarget, emitApiTelemetry, normalizeApiRouteGroup } from "./api-health.server";

describe("API health telemetry normalization and emission", () => {
  it("normalizes API routes without leaking tokens, UUIDs, or query strings", () => {
    expect(normalizeApiRouteGroup("/api/v1/sessions/11111111-1111-4111-8111-111111111111/attendance/bulk?secret=1")).toBe("/api/v1/sessions/:id/attendance/bulk");
    expect(normalizeApiRouteGroup("/api/invite/staff/super-secret-token-value")).toBe("/api/invite/staff/:token");
    expect(normalizeApiRouteGroup("/api/student/exams/22222222-2222-4222-8222-222222222222/departure")).toBe("/api/student/exams/:id/departure");
    expect(normalizeApiRouteGroup("/api/presence/heartbeat")).toBe("/api/presence/heartbeat");
    expect(normalizeApiRouteGroup("/api/wp-admin/probe")).toBe("/api/other");
  });

  it("distinguishes public API requests from browser server functions and skips pages/assets", () => {
    expect(classifyTelemetryTarget("/api/v1/me")).toEqual({ trafficType: "public_api", routeGroup: "/api/v1/me" });
    expect(classifyTelemetryTarget("/_serverFn/abcdef1234", "admin.overview")).toEqual({ trafficType: "server_fn", routeGroup: "/_serverFn/admin.overview" });
    expect(classifyTelemetryTarget("/_serverFn/abcdef1234", null)).toEqual({ trafficType: "server_fn", routeGroup: "/_serverFn" });
    expect(classifyTelemetryTarget("/_build/assets/app.js")).toBeNull();
    expect(classifyTelemetryTarget("/magd/students")).toBeNull();
  });

  it("writes bounded data points and swallows telemetry failures", async () => {
    const writeDataPoint = vi.fn();
    mockEnv.EDRA_ANALYTICS = { writeDataPoint };
    await emitApiTelemetry({
      environment: "production",
      trafficType: "public_api",
      routeGroup: "/api/v1/academies/:id/sessions",
      method: "POST",
      status: 201,
      durationMs: 42,
      academyId: "11111111-1111-4111-8111-111111111111",
    });
    expect(writeDataPoint).toHaveBeenCalledWith({
      indexes: ["11111111-1111-4111-8111-111111111111"],
      blobs: ["production", "public_api", "/api/v1/academies/:id/sessions", "POST", "2xx"],
      doubles: [201, 42, 1],
    });

    await emitApiTelemetry({
      environment: "production",
      trafficType: "server_fn",
      routeGroup: "/_serverFn",
      method: "POST",
      status: 500,
      durationMs: 120,
      academyId: "not-a-uuid",
    });
    expect(writeDataPoint).toHaveBeenLastCalledWith({
      indexes: ["unattributed"],
      blobs: ["production", "server_fn", "/_serverFn", "POST", "5xx"],
      doubles: [500, 120, 1],
    });

    writeDataPoint.mockImplementationOnce(() => { throw new Error("Analytics Engine down"); });
    await expect(emitApiTelemetry({
      environment: "production",
      trafficType: "public_api",
      routeGroup: "/api/v1/me",
      method: "GET",
      status: 200,
      durationMs: 5,
      academyId: null,
    })).resolves.toBeUndefined();
  });
});
