import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/announcements/unread")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/modules/announcements/v1")).unread.GET(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/announcements/v1")).unread.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
