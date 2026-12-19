import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/setup/level")({
  server: {
    handlers: {
      PUT: async ({ request }) => (await import("@/modules/students/setup/v1")).level.PUT(request),
      OPTIONS: async ({ request }) => (await import("@/modules/students/setup/v1")).level.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
