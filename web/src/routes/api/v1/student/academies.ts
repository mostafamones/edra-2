import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/academies")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/students/enrollment/v1")).academies.GET(request),
      OPTIONS: async ({ request }) => (await import("@/modules/students/enrollment/v1")).academies.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
