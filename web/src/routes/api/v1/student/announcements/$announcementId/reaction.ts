import { createFileRoute } from "@tanstack/react-router";

const any = ({ request }: { request: Request }) =>
  new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 });

export const Route = createFileRoute("/api/v1/student/announcements/$announcementId/reaction")({
  server: {
    handlers: {
      PUT: async ({ request, params }) => (await import("@/modules/notifications/student-v1")).studentAnnouncementReaction.PUT(request, params),
      DELETE: async ({ request, params }) => (await import("@/modules/notifications/student-v1")).studentAnnouncementReaction.DELETE(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/notifications/student-v1")).studentAnnouncementReaction.OPTIONS(request),
      ANY: any,
    },
  },
});
