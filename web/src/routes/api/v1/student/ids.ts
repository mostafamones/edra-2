import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/ids")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/students/identity/v1")).ids.GET(request),
      OPTIONS: async ({ request }) => (await import("@/modules/students/identity/v1")).ids.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
