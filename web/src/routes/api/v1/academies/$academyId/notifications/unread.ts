import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/notifications/unread")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/modules/concerns/v1")).notificationUnread.GET(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/concerns/v1")).notificationUnread.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
