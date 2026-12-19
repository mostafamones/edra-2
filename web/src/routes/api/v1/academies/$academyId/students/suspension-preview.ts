import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/academies/$academyId/students/suspension-preview")({
  server: {
    handlers: {
      POST: async ({ request, params }) => (await import("@/lib/api/adapters/v1/academies/[academyId]/students/handler.server")).suspensionPreview.POST(request, params),
      OPTIONS: async ({ request }) => (await import("@/lib/api/adapters/v1/academies/[academyId]/students/handler.server")).suspensionPreview.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
