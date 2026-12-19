import { createFileRoute } from "@tanstack/react-router";

const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];

export const Route = createFileRoute("/api/v1/student/account/avatar")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/modules/account/v1")).studentAccountAvatar.POST(request),
      DELETE: async ({ request }) => (await import("@/modules/account/v1")).studentAccountAvatar.DELETE(request),
      OPTIONS: async ({ request }) => (await import("@/modules/account/v1")).studentAccountAvatar.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: METHODS.includes(request.method) ? 405 : 400 }),
    },
  },
});
