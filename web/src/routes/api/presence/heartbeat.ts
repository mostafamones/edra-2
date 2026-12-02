import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/presence/heartbeat")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/lib/api/adapters/presence/heartbeat/handler.server")).heartbeatPost(request),
      OPTIONS: () => new Response(null, { status: 204, headers: { Allow: "OPTIONS, POST" } }),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
