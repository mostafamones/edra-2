import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/academies/$academyId/units/$unitId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/modules/learning/v1")).unit.GET(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/learning/v1")).unit.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
