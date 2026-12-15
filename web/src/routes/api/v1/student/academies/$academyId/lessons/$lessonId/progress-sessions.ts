import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/academies/$academyId/lessons/$lessonId/progress-sessions")({
  server: {
    handlers: {
      POST: async ({ request, params }) => (await import("@/modules/learning/playback")).progressSessions.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/learning/playback")).progressSessions.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
