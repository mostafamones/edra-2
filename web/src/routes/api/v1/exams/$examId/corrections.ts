import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/exams/$examId/corrections")({
  server: {
    handlers: {
      POST: async ({ request, params }) => (await import("@/lib/api/adapters/v1/exams/[examId]/work/handler.server")).corrections.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/lib/api/adapters/v1/exams/[examId]/work/handler.server")).corrections.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
