import { createFileRoute } from "@tanstack/react-router";

const any = ({ request }: { request: Request }) =>
  new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 });

export const Route = createFileRoute("/api/v1/student/notifications/$notificationId/read")({
  server: {
    handlers: {
      POST: async ({ request, params }) => (await import("@/modules/notifications/student-v1")).studentNotificationRead.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/notifications/student-v1")).studentNotificationRead.OPTIONS(request),
      ANY: any,
    },
  },
});
