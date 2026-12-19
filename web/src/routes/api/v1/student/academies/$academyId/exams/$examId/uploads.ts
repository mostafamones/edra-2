import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/academies/$academyId/exams/$examId/uploads")({
  server: {
    handlers: {
      POST: async ({ request, params }) => (await import("@/modules/learning/exam-uploads")).uploads.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/learning/exam-uploads")).uploads.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
