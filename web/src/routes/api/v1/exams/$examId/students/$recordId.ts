import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/exams/$examId/students/$recordId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/lib/api/adapters/v1/exams/[examId]/work/handler.server")).student.GET(request, params),
      OPTIONS: async ({ request }) => (await import("@/lib/api/adapters/v1/exams/[examId]/work/handler.server")).student.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
