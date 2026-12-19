import { createFileRoute } from "@tanstack/react-router";

const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];

export const Route = createFileRoute("/api/v1/student/account/preferences")({
  server: {
    handlers: {
      PATCH: async ({ request }) => (await import("@/modules/account/v1")).studentAccountPreferences.PATCH(request),
      OPTIONS: async ({ request }) => (await import("@/modules/account/v1")).studentAccountPreferences.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: METHODS.includes(request.method) ? 405 : 400 }),
    },
  },
});
