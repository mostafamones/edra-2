import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/concerns")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/modules/concerns/v1")).concerns.GET(request, params),
      POST: async ({ request, params }) => (await import("@/modules/concerns/v1")).concerns.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/concerns/v1")).concerns.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
