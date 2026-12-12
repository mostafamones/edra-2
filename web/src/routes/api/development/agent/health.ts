import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/development/agent/health")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/lib/api/adapters/development/agent/handler.server")).agentHealthGet(request),
      OPTIONS: () => new Response(null, { status: 204, headers: { Allow: "GET, HEAD, OPTIONS" } }),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
