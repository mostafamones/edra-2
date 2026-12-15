import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/announcements")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/modules/announcements/v1")).announcements.GET(request, params),
      POST: async ({ request, params }) => (await import("@/modules/announcements/v1")).announcements.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/announcements/v1")).announcements.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
