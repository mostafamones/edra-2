import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/lessons")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/learning/v1")).library.GET(request),
      OPTIONS: async ({ request }) => (await import("@/modules/learning/v1")).library.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
