import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/announcements/$announcementId/schedule")({
  server: {
    handlers: {
      DELETE: async ({ request, params }) => (await import("@/modules/announcements/v1")).schedule.DELETE(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/announcements/v1")).schedule.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
