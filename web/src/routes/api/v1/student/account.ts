import { createFileRoute } from "@tanstack/react-router";

const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];

export const Route = createFileRoute("/api/v1/student/account")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/account/v1")).studentAccount.GET(request),
      PATCH: async ({ request }) => (await import("@/modules/account/v1")).studentAccount.PATCH(request),
      OPTIONS: async ({ request }) => (await import("@/modules/account/v1")).studentAccount.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: METHODS.includes(request.method) ? 405 : 400 }),
    },
  },
});
