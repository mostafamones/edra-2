import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/setup/parent-codes/current")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/students/setup/v1")).currentParentCode.GET(request),
      OPTIONS: async ({ request }) => (await import("@/modules/students/setup/v1")).currentParentCode.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
