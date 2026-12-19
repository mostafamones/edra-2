import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/academies/$academyId/lessons/$lessonId/extension")({
  server: {
    handlers: {
      POST: async ({ request, params }) => (await import("@/modules/learning/playback")).extension.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/learning/playback")).extension.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
