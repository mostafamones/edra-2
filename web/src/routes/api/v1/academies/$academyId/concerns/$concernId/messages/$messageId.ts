import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/concerns/$concernId/messages/$messageId")({
  server: {
    handlers: {
      PATCH: async ({ request, params }) => (await import("@/modules/concerns/v1")).message.PATCH(request, params),
      DELETE: async ({ request, params }) => (await import("@/modules/concerns/v1")).message.DELETE(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/concerns/v1")).message.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
