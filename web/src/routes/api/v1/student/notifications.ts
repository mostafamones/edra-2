import { createFileRoute } from "@tanstack/react-router";

const any = ({ request }: { request: Request }) =>
  new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 });

export const Route = createFileRoute("/api/v1/student/notifications")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/notifications/student-v1")).studentNotifications.GET(request),
      OPTIONS: async ({ request }) => (await import("@/modules/notifications/student-v1")).studentNotifications.OPTIONS(request),
      ANY: any,
    },
  },
});
