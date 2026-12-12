import { createFileRoute } from "@tanstack/react-router";

// One Meta webhook for the Edra WhatsApp app: parent-message statuses and inbound verification
// messages are processed independently.
async function events(request: Request) {
  const [{ webhookEvents }, family, verification] = await Promise.all([
    import("@/lib/messaging/webhook.server"), import("@/modules/family/dispatch.server"), import("@/modules/verification/server"),
  ]);
  return webhookEvents(request, [family.recordParentMessageStatuses, payload => verification.consumeInboundVerifications(payload)]);
}

export const Route = createFileRoute("/api/webhooks/whatsapp")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/lib/messaging/webhook.server")).webhookVerification(request),
      POST: ({ request }) => events(request),
      OPTIONS: () => new Response(null, { status: 204, headers: { Allow: "GET, HEAD, OPTIONS, POST" } }),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
