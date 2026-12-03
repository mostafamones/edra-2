import "@tanstack/react-start/server-only";
import { env } from "cloudflare:workers";

export type TrafficType = "public_api" | "server_fn";

export type ApiTelemetrySample = {
  environment: string;
  trafficType: TrafficType;
  routeGroup: string;
  method: string;
  status: number;
  durationMs: number;
  academyId: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

const EXACT_API_GROUPS = new Set([
  "/api/v1/me",
  "/api/v1/academies",
  "/api/sessions",
  "/api/students",
  "/api/presence/heartbeat",
  "/api/webhooks/mux",
  "/api/mcp",
  "/api/mcp/authorize",
  "/api/mcp/token",
  "/api/mcp/revoke",
  "/api/development/enter",
  "/api/development/exit",
  "/api/development/failures",
  "/api/development/return",
  "/api/development/status",
  "/api/development/switch",
  "/api/students/imports",
  "/api/students/imports/logs",
  "/api/sessions/history",
]);

/**
 * Maps an API pathname to a bounded, privacy-safe route group without query strings, tokens,
 * raw record IDs, or arbitrary 404 scanner paths.
 */
export function normalizeApiRouteGroup(pathname: string): string {
  const clean = pathname.split("?")[0] ?? "/";
  if (EXACT_API_GROUPS.has(clean)) return clean;

  if (/^\/api\/v1\/academies\/[^/]+\/(?:sessions|schedules|assignments|exams|concerns)$/.test(clean)) {
    const tail = clean.split("/").pop();
    return `/api/v1/academies/:id/${tail}`;
  }
  if (/^\/api\/v1\/academies\/[^/]+\/concerns\/(?:participants|search)$/.test(clean)) {
    const tail = clean.split("/").pop();
    return `/api/v1/academies/:id/concerns/${tail}`;
  }
  if (/^\/api\/v1\/sessions\/[^/]+\/attendance(?:\/(?:bulk|attendees|unrecorded-absences))?$/.test(clean)) {
    const parts = clean.split("/");
    return parts.length === 6 ? "/api/v1/sessions/:id/attendance" : `/api/v1/sessions/:id/attendance/${parts[6]}`;
  }
  if (/^\/api\/v1\/sessions\/[^/]+\/attendance\/[^/]+$/.test(clean)) return "/api/v1/sessions/:id/attendance/:recordId";
  if (/^\/api\/v1\/assignments\/[^/]+(?:\/(?:students|results\/publications))?$/.test(clean)) {
    if (clean.endsWith("/results/publications")) return "/api/v1/assignments/:id/results/publications";
    if (clean.endsWith("/students")) return "/api/v1/assignments/:id/students";
    return "/api/v1/assignments/:id";
  }
  if (/^\/api\/v1\/assignments\/[^/]+\/students\/[^/]+(?:\/(?:marks|work))?$/.test(clean)) {
    if (clean.endsWith("/marks")) return "/api/v1/assignments/:id/students/:recordId/marks";
    if (clean.endsWith("/work")) return "/api/v1/assignments/:id/students/:recordId/work";
    return "/api/v1/assignments/:id/students/:recordId";
  }
  if (/^\/api\/v1\/assignments\/[^/]+\/students\/resolve$/.test(clean)) return "/api/v1/assignments/:id/students/resolve";
  if (/^\/api\/v1\/exams\/[^/]+(?:\/(?:students|departures))?$/.test(clean)) {
    if (clean.endsWith("/students")) return "/api/v1/exams/:id/students";
    if (clean.endsWith("/departures")) return "/api/v1/exams/:id/departures";
    return "/api/v1/exams/:id";
  }
  if (/^\/api\/v1\/quizzes\/[^/]+/.test(clean)) return "/api/v1/quizzes/:id";
  if (/^\/api\/v1\/concerns(?:\/[^/]+)?/.test(clean)) {
    if (clean.endsWith("/messages")) return "/api/v1/concerns/:id/messages";
    if (clean.endsWith("/read")) return "/api/v1/concerns/:id/read";
    if (clean.endsWith("/typing")) return "/api/v1/concerns/:id/typing";
    if (clean.endsWith("/attachments")) return "/api/v1/concerns/:id/attachments";
    if (clean.endsWith("/reopen") || clean.endsWith("/settle")) return `/api/v1/concerns/:id/${clean.split("/").pop()}`;
    return clean.split("/").length > 4 ? "/api/v1/concerns/:id" : "/api/v1/concerns";
  }
  if (/^\/api\/student\/exams\/[^/]+\/departure$/.test(clean)) return "/api/student/exams/:id/departure";
  if (/^\/api\/sessions\/[^/]+\/attendance$/.test(clean)) return "/api/sessions/:id/attendance";
  if (/^\/api\/sessions\/[^/]+$/.test(clean)) return "/api/sessions/:id";
  if (/^\/api\/students\/imports\/[^/]+$/.test(clean)) return "/api/students/imports/:id";
  if (/^\/api\/students\/[^/]+$/.test(clean)) return "/api/students/:id";
  if (/^\/api\/invite\/(?:staff|student|booking)\/[^/]+$/.test(clean)) {
    const kind = clean.split("/")[3];
    return `/api/invite/${kind}/:token`;
  }
  if (/^\/api\/admin(?:\/|$)/.test(clean)) return "/api/admin";
  return "/api/other";
}

export function classifyTelemetryTarget(
  pathname: string,
  serverFnRouteGroup?: string | null,
): { trafficType: TrafficType; routeGroup: string } | null {
  const clean = pathname.split("?")[0] ?? "/";
  const serverFnBase = process.env.TSS_SERVER_FN_BASE || "/_serverFn/";
  if (clean.startsWith(serverFnBase)) {
    const group = serverFnRouteGroup && /^[a-z0-9._-]+$/i.test(serverFnRouteGroup) ? `/_serverFn/${serverFnRouteGroup}` : "/_serverFn";
    return { trafficType: "server_fn", routeGroup: group };
  }
  if (clean === "/api" || clean.startsWith("/api/")) {
    return { trafficType: "public_api", routeGroup: normalizeApiRouteGroup(clean) };
  }
  return null;
}

export function telemetryEnvironment(): string {
  const explicit = process.env.EDRA_ENVIRONMENT?.trim();
  if (explicit && /^[a-z0-9_-]{1,32}$/i.test(explicit)) return explicit.toLowerCase();
  return process.env.NODE_ENV === "production" ? "production" : "development";
}

export function statusClassOf(status: number): "2xx" | "3xx" | "4xx" | "5xx" {
  if (status >= 500) return "5xx";
  if (status >= 400) return "4xx";
  if (status >= 300) return "3xx";
  return "2xx";
}

/**
 * Writes a single privacy-safe data point to Cloudflare Workers Analytics Engine.
 * Never throws: telemetry failures must leave the original request response intact.
 */
export async function emitApiTelemetry(sample: ApiTelemetrySample): Promise<void> {
  try {
    const dataset = env?.EDRA_ANALYTICS;
    if (!dataset || typeof dataset.writeDataPoint !== "function") return;
    const academyIndex = sample.academyId && UUID.test(sample.academyId) ? sample.academyId.toLowerCase() : "unattributed";
    const method = ALLOWED_METHODS.has(sample.method.toUpperCase()) ? sample.method.toUpperCase() : "OTHER";
    const status = Number.isFinite(sample.status) ? Math.max(100, Math.min(599, Math.round(sample.status))) : 500;
    const durationMs = Number.isFinite(sample.durationMs) ? Math.max(0, Math.round(sample.durationMs)) : 0;

    dataset.writeDataPoint({
      indexes: [academyIndex],
      blobs: [
        sample.environment,
        sample.trafficType,
        sample.routeGroup.slice(0, 128),
        method,
        statusClassOf(status),
      ],
      doubles: [status, durationMs, 1],
    });
  } catch {
    // Telemetry outages or binding errors never impact request handling.
  }
}
