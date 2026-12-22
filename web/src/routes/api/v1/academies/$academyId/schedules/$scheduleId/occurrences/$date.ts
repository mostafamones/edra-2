import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/schedules/$scheduleId/occurrences/$date")({
  server: {
    handlers: {
      PATCH: async ({ request, params }) => (await import("@/lib/api/adapters/v1/academies/[academyId]/schedules/handler.server")).PATCH_OCCURRENCE(request, params),
      OPTIONS: async ({ request }) => (await import("@/lib/api/adapters/v1/academies/[academyId]/schedules/handler.server")).OPTIONS_OCCURRENCE(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
