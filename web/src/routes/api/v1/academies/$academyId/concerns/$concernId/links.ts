import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/concerns/$concernId/links")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/modules/concerns/v1")).links.GET(request, params),
      POST: async ({ request, params }) => (await import("@/modules/concerns/v1")).links.POST(request, params),
      DELETE: async ({ request, params }) => (await import("@/modules/concerns/v1")).links.DELETE(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/concerns/v1")).links.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
