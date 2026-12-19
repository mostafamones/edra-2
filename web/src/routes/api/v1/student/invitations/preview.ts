import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/invitations/preview")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/modules/students/enrollment/v1")).invitationPreview.POST(request),
      OPTIONS: async ({ request }) => (await import("@/modules/students/enrollment/v1")).invitationPreview.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
