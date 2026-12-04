import "@tanstack/react-start/server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Meta WhatsApp Cloud API adapter for academic parent messages from Edra's own sender. Provider
 * details stay here; callers see template sends, outcomes and status events. Authentication
 * messaging is a separate Edge Function and does not use this adapter.
 */
export type ParentTemplate = { name: string; language: string };
export type WhatsAppConfig = {
  mode: "test" | "live";
  phoneNumberId: string;
  accessToken: string;
  appSecret: string;
  verifyToken: string;
  graphApiVersion: string;
  templates: Record<string, ParentTemplate>;
  /** Test mode only: the only numbers that may receive messages. */
  testRecipients: string[] | null;
};

const KINDS = ["absence", "absence_correction", "recovery", "result", "result_correction"] as const;
const templateShape = /^[a-z0-9_]{1,512}$/;
const languageShape = /^[a-z]{2,3}(?:_[A-Z]{2})?$/;
const phoneShape = /^\+201[0125][0-9]{8}$/;

/** Null (dispatch disabled) unless every required value, including one approved template per kind, is configured. */
export function whatsappConfig(env: Record<string, string | undefined> = process.env): WhatsAppConfig | null {
  const mode = env.WHATSAPP_PARENT_MODE;
  if (mode !== "test" && mode !== "live") return null;
  const required = [env.WHATSAPP_PARENT_PHONE_NUMBER_ID, env.WHATSAPP_PARENT_ACCESS_TOKEN, env.WHATSAPP_APP_SECRET, env.WHATSAPP_WEBHOOK_VERIFY_TOKEN];
  if (required.some(value => !value)) return null;
  let templates: Record<string, ParentTemplate>;
  try { templates = JSON.parse(env.WHATSAPP_PARENT_TEMPLATES ?? ""); } catch { return null; }
  if (!templates || typeof templates !== "object" || !KINDS.every(kind => templateShape.test(templates[kind]?.name ?? "") && languageShape.test(templates[kind]?.language ?? ""))) return null;
  const testRecipients = mode === "test" ? (env.WHATSAPP_PARENT_TEST_RECIPIENTS ?? "").split(",").map(value => value.trim()).filter(Boolean) : null;
  if (testRecipients && (!testRecipients.length || !testRecipients.every(value => phoneShape.test(value)))) return null;
  const version = env.WHATSAPP_GRAPH_API_VERSION ?? "v23.0";
  if (!/^v\d+\.\d+$/.test(version)) return null;
  return {
    mode, phoneNumberId: env.WHATSAPP_PARENT_PHONE_NUMBER_ID!, accessToken: env.WHATSAPP_PARENT_ACCESS_TOKEN!, appSecret: env.WHATSAPP_APP_SECRET!,
    verifyToken: env.WHATSAPP_WEBHOOK_VERIFY_TOKEN!, graphApiVersion: version, templates, testRecipients,
  };
}

export type SendOutcome =
  | { outcome: "accepted"; providerMessageId: string }
  | { outcome: "failed" | "retry" | "uncertain"; errorCode: string; errorDetail: string | null };

/** Meta errors that mean the request was refused before sending, so a later retry is safe. */
const RETRYABLE = new Set([4, 80007, 130429, 131048, 131056]);

/** Sends one template message. Never throws; an unknown result is uncertain, never assumed unsent. */
export async function sendTemplate(config: WhatsAppConfig, to: string, template: ParentTemplate, parameters: string[], callbackData: string,
  send: typeof fetch = fetch): Promise<SendOutcome> {
  const url = `https://graph.facebook.com/${config.graphApiVersion}/${encodeURIComponent(config.phoneNumberId)}/messages`;
  let response: Response;
  try {
    response = await send(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${config.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp", recipient_type: "individual", to: to.replace(/^\+/, ""), type: "template",
        biz_opaque_callback_data: callbackData,
        template: { name: template.name, language: { code: template.language }, components: [{ type: "body", parameters: parameters.map(text => ({ type: "text", text })) }] },
      }),
    });
  } catch {
    return { outcome: "uncertain", errorCode: "network", errorDetail: null };
  }
  const body = await response.json().catch(() => null) as { messages?: { id?: unknown }[]; error?: { code?: unknown; message?: unknown } } | null;
  const id = body?.messages?.[0]?.id;
  if (response.ok && typeof id === "string" && id) return { outcome: "accepted", providerMessageId: id };
  const code = typeof body?.error?.code === "number" ? body.error.code : null;
  const detail = typeof body?.error?.message === "string" ? body.error.message.slice(0, 500) : null;
  if (response.ok || response.status >= 500) return { outcome: "uncertain", errorCode: `http_${response.status}`, errorDetail: detail };
  if (response.status === 429 || (code !== null && RETRYABLE.has(code))) return { outcome: "retry", errorCode: String(code ?? 429), errorDetail: detail };
  return { outcome: "failed", errorCode: String(code ?? `http_${response.status}`), errorDetail: detail };
}

/** X-Hub-Signature-256 over the raw body. */
export function validSignature(appSecret: string, rawBody: string, header: string | null): boolean {
  const match = /^sha256=([0-9a-f]{64})$/.exec(header ?? "");
  if (!match) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  return timingSafeEqual(expected, Buffer.from(match[1], "hex"));
}

export type StatusEvent = {
  eventKey: string; providerMessageId: string; attemptId: string | null;
  status: "sent" | "delivered" | "read" | "failed"; errorCode: string | null; errorDetail: string | null;
};

const uuidShape = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Message status events from a webhook payload; anything else (inbound messages, other fields) is ignored. */
export function statusEvents(payload: unknown): StatusEvent[] {
  const events: StatusEvent[] = [];
  const entries = (payload as { entry?: unknown })?.entry;
  if (!Array.isArray(entries)) return events;
  for (const entry of entries) for (const change of (entry as { changes?: unknown[] })?.changes ?? []) {
    const statuses = (change as { value?: { statuses?: unknown } })?.value?.statuses;
    if (!Array.isArray(statuses)) continue;
    for (const raw of statuses) {
      const item = raw as { id?: unknown; status?: unknown; timestamp?: unknown; biz_opaque_callback_data?: unknown; errors?: { code?: unknown; title?: unknown; message?: unknown }[] };
      if (typeof item.id !== "string" || !item.id || item.id.length > 200) continue;
      if (item.status !== "sent" && item.status !== "delivered" && item.status !== "read" && item.status !== "failed") continue;
      const error = item.errors?.[0];
      events.push({
        eventKey: `${item.id}:${item.status}`,
        providerMessageId: item.id,
        attemptId: typeof item.biz_opaque_callback_data === "string" && uuidShape.test(item.biz_opaque_callback_data) ? item.biz_opaque_callback_data : null,
        status: item.status,
        errorCode: error && (typeof error.code === "number" || typeof error.code === "string") ? String(error.code).slice(0, 100) : null,
        errorDetail: error ? String(error.message ?? error.title ?? "").slice(0, 500) || null : null,
      });
    }
  }
  return events;
}
