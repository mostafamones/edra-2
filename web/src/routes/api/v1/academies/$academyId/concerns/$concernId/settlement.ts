import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/concerns/$concernId/settlement")({
  server: {
    handlers: {
      POST: async ({ request, params }) => (await import("@/modules/concerns/v1")).settlement.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/concerns/v1")).settlement.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
