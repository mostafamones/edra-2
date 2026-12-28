import { createFileRoute } from "@tanstack/react-router";

const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];

export const Route = createFileRoute("/api/v1/account/avatar")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/modules/account/v1")).accountAvatar.POST(request),
      DELETE: async ({ request }) => (await import("@/modules/account/v1")).accountAvatar.DELETE(request),
      OPTIONS: async ({ request }) => (await import("@/modules/account/v1")).accountAvatar.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: METHODS.includes(request.method) ? 405 : 400 }),
    },
  },
});
