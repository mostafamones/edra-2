import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/search")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/learning/search/v1")).search.GET(request),
      OPTIONS: async ({ request }) => (await import("@/modules/learning/search/v1")).search.OPTIONS(request),
      ANY: ({ request }) =>
        new Response(null, {
          status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400,
        }),
    },
  },
});
