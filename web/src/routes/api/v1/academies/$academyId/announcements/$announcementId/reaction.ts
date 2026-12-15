import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/announcements/$announcementId/reaction")({
  server: {
    handlers: {
      PUT: async ({ request, params }) => (await import("@/modules/announcements/v1")).reaction.PUT(request, params),
      DELETE: async ({ request, params }) => (await import("@/modules/announcements/v1")).reaction.DELETE(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/announcements/v1")).reaction.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
