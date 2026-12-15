import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/setup/parent-codes")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/modules/students/setup/v1")).parentCodes.POST(request),
      OPTIONS: async ({ request }) => (await import("@/modules/students/setup/v1")).parentCodes.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
