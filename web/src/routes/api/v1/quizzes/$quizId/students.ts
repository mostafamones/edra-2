import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/quizzes/$quizId/students")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/lib/api/adapters/v1/quizzes/[quizId]/students/handler.server")).GET(request),
      OPTIONS: async ({ request }) => (await import("@/lib/api/adapters/v1/quizzes/[quizId]/students/handler.server")).OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
