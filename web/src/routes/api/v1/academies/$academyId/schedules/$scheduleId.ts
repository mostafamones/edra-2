import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/schedules/$scheduleId")({
  server: {
    handlers: {
      PATCH: async ({ request, params }) => (await import("@/lib/api/adapters/v1/academies/[academyId]/schedules/handler.server")).PATCH_ONE(request, params),
      OPTIONS: async ({ request }) => (await import("@/lib/api/adapters/v1/academies/[academyId]/schedules/handler.server")).OPTIONS_ONE(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
