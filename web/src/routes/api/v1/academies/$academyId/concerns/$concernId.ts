import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/concerns/$concernId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/modules/concerns/v1")).concern.GET(request, params),
      PATCH: async ({ request, params }) => (await import("@/modules/concerns/v1")).concern.PATCH(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/concerns/v1")).concern.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
