import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/academies/$academyId/lessons/$lessonId/items/$itemId/authorization")({
  server: {
    handlers: {
      POST: async ({ request, params }) => (await import("@/modules/learning/playback")).authorization.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/learning/playback")).authorization.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
