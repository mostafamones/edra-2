import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/notes")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/modules/notes/v1")).notes.GET(request, params),
      POST: async ({ request, params }) => (await import("@/modules/notes/v1")).notes.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/notes/v1")).notes.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
