import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/signup/verifications")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/modules/verification/v1")).signupVerifications.POST(request),
      OPTIONS: async ({ request }) => (await import("@/modules/verification/v1")).signupVerifications.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
