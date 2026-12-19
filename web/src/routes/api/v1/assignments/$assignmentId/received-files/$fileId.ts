import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/assignments/$assignmentId/received-files/$fileId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/lib/api/adapters/v1/assignments/[assignmentId]/received/handler.server")).GET_FILE(request, params),
      OPTIONS: async ({ request }) => (await import("@/lib/api/adapters/v1/assignments/[assignmentId]/received/handler.server")).OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
