import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/academies/$academyId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/modules/students/enrollment/v1")).academy.GET(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/students/enrollment/v1")).academy.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
