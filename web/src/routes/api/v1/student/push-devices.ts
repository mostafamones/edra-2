import { createFileRoute } from "@tanstack/react-router";

const any = ({ request }: { request: Request }) =>
  new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 });

export const Route = createFileRoute("/api/v1/student/push-devices")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/modules/notifications/student-v1")).studentPushDevices.POST(request),
      DELETE: async ({ request }) => (await import("@/modules/notifications/student-v1")).studentPushDevices.DELETE(request),
      OPTIONS: async ({ request }) => (await import("@/modules/notifications/student-v1")).studentPushDevices.OPTIONS(request),
      ANY: any,
    },
  },
});
