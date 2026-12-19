import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/setup/parent-codes/$id/verification")({
  server: {
    handlers: {
      POST: async ({ request, params }) => (await import("@/modules/students/setup/v1")).parentCodeVerification.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/students/setup/v1")).parentCodeVerification.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
