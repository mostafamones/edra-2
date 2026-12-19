import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/auth/recovery/verification")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/modules/auth/v1")).recoveryVerification.POST(request),
      OPTIONS: async ({ request }) => (await import("@/modules/auth/v1")).recoveryVerification.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
