import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/notes/students")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/modules/notes/v1")).students.GET(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/notes/v1")).students.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
