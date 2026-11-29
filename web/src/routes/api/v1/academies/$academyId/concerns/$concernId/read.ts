import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/concerns/$concernId/read")({
  server: {
    handlers: {
      POST: async ({ request, params }) => (await import("@/modules/concerns/v1")).readState.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/concerns/v1")).readState.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
