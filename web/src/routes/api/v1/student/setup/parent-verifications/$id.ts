import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/setup/parent-verifications/$id")({
  server: {
    handlers: {
      DELETE: async ({ request, params }) => (await import("@/modules/verification/v1")).parentVerification.DELETE(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/verification/v1")).parentVerification.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
