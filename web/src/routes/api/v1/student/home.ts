import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/home")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/learning/home/v1")).home.GET(request),
      OPTIONS: async ({ request }) => (await import("@/modules/learning/home/v1")).home.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
