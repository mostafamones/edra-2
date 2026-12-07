import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/webhooks/whatsapp")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/family/dispatch.server")).webhookVerification(request),
      POST: async ({ request }) => (await import("@/modules/family/dispatch.server")).webhookEvents(request),
      OPTIONS: () => new Response(null, { status: 204, headers: { Allow: "GET, HEAD, OPTIONS, POST" } }),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
