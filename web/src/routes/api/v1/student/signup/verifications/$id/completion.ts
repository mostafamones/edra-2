import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/signup/verifications/$id/completion")({
  server: {
    handlers: {
      POST: async ({ request, params }) => (await import("@/modules/verification/v1")).signupVerificationCompletion.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/verification/v1")).signupVerificationCompletion.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
