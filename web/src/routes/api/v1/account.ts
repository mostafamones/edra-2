import { createFileRoute } from "@tanstack/react-router";

const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];

export const Route = createFileRoute("/api/v1/account")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/account/v1")).account.GET(request),
      PATCH: async ({ request }) => (await import("@/modules/account/v1")).account.PATCH(request),
      OPTIONS: async ({ request }) => (await import("@/modules/account/v1")).account.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: METHODS.includes(request.method) ? 405 : 400 }),
    },
  },
});
