import { createFileRoute } from "@tanstack/react-router";

// An academy's own WhatsApp account webhook: verified with that academy's verify token and app
// secret (Vault secrets), and limited to its own parent-message statuses and template changes.
async function sender(key: string) {
  return (await import("@/modules/family/dispatch.server")).ownWebhookSender(key);
}

export const Route = createFileRoute("/api/webhooks/whatsapp/$key")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const own = await sender(params.key);
        if (!own) return new Response(null, { status: 404 });
        return (await import("@/lib/messaging/webhook.server")).webhookVerification(request, own);
      },
      POST: async ({ request, params }) => {
        const own = await sender(params.key);
        if (!own) return new Response(null, { status: 404 });
        const [{ webhookEvents }, family] = await Promise.all([import("@/lib/messaging/webhook.server"), import("@/modules/family/dispatch.server")]);
        return webhookEvents(request, [payload => family.recordParentMessageStatuses(payload, own.academyId)], own);
      },
      OPTIONS: () => new Response(null, { status: 204, headers: { Allow: "GET, HEAD, OPTIONS, POST" } }),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
