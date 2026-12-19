import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/attendance")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/attendance/student-records/v1")).studentAttendance.GET(request),
      OPTIONS: async ({ request }) => (await import("@/modules/attendance/student-records/v1")).studentAttendance.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
