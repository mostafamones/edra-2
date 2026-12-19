import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/setup/parent-verifications")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/modules/verification/v1")).parentVerifications.POST(request),
      OPTIONS: async ({ request }) => (await import("@/modules/verification/v1")).parentVerifications.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
