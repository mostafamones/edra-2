import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/setup")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/students/setup/v1")).setup.GET(request),
      OPTIONS: async ({ request }) => (await import("@/modules/students/setup/v1")).setup.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
