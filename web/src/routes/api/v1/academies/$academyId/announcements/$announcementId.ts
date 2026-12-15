import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/announcements/$announcementId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/modules/announcements/v1")).announcement.GET(request, params),
      PATCH: async ({ request, params }) => (await import("@/modules/announcements/v1")).announcement.PATCH(request, params),
      DELETE: async ({ request, params }) => (await import("@/modules/announcements/v1")).announcement.DELETE(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/announcements/v1")).announcement.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
