import "@tanstack/react-start/server-only";

import { validSignature, whatsappWebhookConfig, type WebhookConfig } from "./whatsapp";

/**
 * The single Meta WhatsApp webhook. It authenticates the request with webhook-only credentials (app
 * secret and verify token), independent of any outbound sender configuration, then hands the parsed
 * payload to each consumer. Consumers run independently and must be idempotent: when any of them
 * reports a failure the response is 500 so Meta redelivers the whole payload.
 */
export type WebhookConsumer = (payload: unknown) => Promise<boolean>;

const MAX_BODY = 1_000_000;

/** GET: Meta's subscription handshake. */
export function webhookVerification(request: Request, config: WebhookConfig | null = whatsappWebhookConfig()): Response {
  const url = new URL(request.url);
  if (!config || url.searchParams.get("hub.mode") !== "subscribe" || url.searchParams.get("hub.verify_token") !== config.verifyToken) {
    return new Response(null, { status: 403 });
  }
  return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
}

/** POST: a payload signed with X-Hub-Signature-256 over the raw body. */
export async function webhookEvents(request: Request, consumers: WebhookConsumer[], config: WebhookConfig | null = whatsappWebhookConfig()): Promise<Response> {
  if (!config) return new Response(null, { status: 503 });
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY) return new Response(null, { status: 413 });
  const raw = await request.text();
  if (raw.length > MAX_BODY || !validSignature(config.appSecret, raw, request.headers.get("x-hub-signature-256"))) return new Response(null, { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return new Response(null, { status: 400 }); }
  const results = await Promise.all(consumers.map(consumer => consumer(payload).catch(() => false)));
  return new Response(null, { status: results.every(Boolean) ? 200 : 500 });
}
