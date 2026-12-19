import { createFileRoute } from "@tanstack/react-router";

const any = ({ request }: { request: Request }) =>
  new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 });

export const Route = createFileRoute("/api/v1/student/notifications/read-all")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/modules/notifications/student-v1")).studentNotificationsReadAll.POST(request),
      OPTIONS: async ({ request }) => (await import("@/modules/notifications/student-v1")).studentNotificationsReadAll.OPTIONS(request),
      ANY: any,
    },
  },
});
