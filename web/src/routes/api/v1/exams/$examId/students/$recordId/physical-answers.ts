import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/exams/$examId/students/$recordId/physical-answers")({
  server: {
    handlers: {
      PATCH: async ({ request, params }) => (await import("@/lib/api/adapters/v1/exams/[examId]/work/handler.server")).physicalAnswers.PATCH(request, params),
      OPTIONS: async ({ request }) => (await import("@/lib/api/adapters/v1/exams/[examId]/work/handler.server")).physicalAnswers.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
