import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/concerns/$concernId/participants/$userId")({
  server: {
    handlers: {
      DELETE: async ({ request, params }) => (await import("@/modules/concerns/v1")).participant.DELETE(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/concerns/v1")).participant.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
