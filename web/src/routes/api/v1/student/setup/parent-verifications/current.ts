import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/setup/parent-verifications/current")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/verification/v1")).currentParentVerification.GET(request),
      OPTIONS: async ({ request }) => (await import("@/modules/verification/v1")).currentParentVerification.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
