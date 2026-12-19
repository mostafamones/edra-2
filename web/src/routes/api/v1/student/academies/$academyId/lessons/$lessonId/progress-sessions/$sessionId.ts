import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/academies/$academyId/lessons/$lessonId/progress-sessions/$sessionId")({
  server: {
    handlers: {
      PUT: async ({ request, params }) => (await import("@/modules/learning/playback")).progressSession.PUT(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/learning/playback")).progressSession.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
