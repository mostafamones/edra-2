import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/signup/verifications/$id/status")({
  server: {
    handlers: {
      POST: async ({ request, params }) => (await import("@/modules/verification/v1")).signupVerificationStatus.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/verification/v1")).signupVerificationStatus.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
