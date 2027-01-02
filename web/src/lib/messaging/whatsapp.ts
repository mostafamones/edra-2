import "@tanstack/react-start/server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Meta WhatsApp Cloud API adapter: academic parent messages from Edra's sender or an academy's own
 * account, account and template reads, and the shared webhook parsing (signature, status events,
 * template status changes, inbound messages). Provider details stay here; callers see sends,
 * outcomes and parsed events. Authentication OTP messaging is a separate Edge Function and does not
 * use this adapter.
 */
export type ParentTemplate = { name: string; language: string };

/** The account a send or read uses: Edra's parent sender or an academy's own account. */
export type WhatsAppSender = { phoneNumberId: string; accessToken: string; graphApiVersion: string };

export type WhatsAppConfig = WhatsAppSender & {
  mode: "test" | "live";
  /** Edra's WhatsApp Business Account, used only to read its library templates' approval status. */
  businessAccountId: string | null;
  /** Test mode only: the only numbers that may receive Edra-sender messages. */
  testRecipients: string[] | null;
};

const phoneShape = /^\+201[0125][0-9]{8}$/;
const versionShape = /^v\d+\.\d+$/;

export const graphApiVersion = (env: Record<string, string | undefined> = process.env) => {
  const version = env.WHATSAPP_GRAPH_API_VERSION ?? "v23.0";
  return versionShape.test(version) ? version : null;
};

/** Edra's parent sender. Null (Edra-sender dispatch disabled) unless every required value is configured. */
export function whatsappConfig(env: Record<string, string | undefined> = process.env): WhatsAppConfig | null {
  const mode = env.WHATSAPP_PARENT_MODE;
  if (mode !== "test" && mode !== "live") return null;
  const phoneNumberId = env.WHATSAPP_PARENT_PHONE_NUMBER_ID?.trim();
  const accessToken = env.WHATSAPP_PARENT_ACCESS_TOKEN?.trim();
  if (!phoneNumberId || !accessToken || !env.WHATSAPP_APP_SECRET || !env.WHATSAPP_WEBHOOK_VERIFY_TOKEN) return null;
  const testRecipients = mode === "test" ? (env.WHATSAPP_PARENT_TEST_RECIPIENTS ?? "").split(",").map(value => value.trim()).filter(Boolean) : null;
  if (testRecipients && (!testRecipients.length || !testRecipients.every(value => phoneShape.test(value)))) return null;
  const version = graphApiVersion(env);
  if (!version) return null;
  const businessAccountId = env.WHATSAPP_PARENT_BUSINESS_ACCOUNT_ID?.trim();
  return { mode, phoneNumberId, accessToken, graphApiVersion: version, businessAccountId: businessAccountId && /^\d{1,30}$/.test(businessAccountId) ? businessAccountId : null, testRecipients };
}

/**
 * The webhook needs only the app secret (POST signatures) and verify token (GET subscription), so it
 * works whether or not outbound parent dispatch is configured. Null when either is missing.
 */
export type WebhookConfig = { appSecret: string; verifyToken: string };
export function whatsappWebhookConfig(env: Record<string, string | undefined> = process.env): WebhookConfig | null {
  const appSecret = env.WHATSAPP_APP_SECRET?.trim();
  const verifyToken = env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim();
  return appSecret && verifyToken ? { appSecret, verifyToken } : null;
}

/**
 * The Edra number that receives verification messages: its Cloud API phone number id (inbound
 * messages to any other id are ignored) and its international digits for wa.me links. Null disables
 * inbound verification.
 */
export type InboundConfig = { phoneNumberId: string; number: string };
export function whatsappInboundConfig(env: Record<string, string | undefined> = process.env): InboundConfig | null {
  const phoneNumberId = env.WHATSAPP_VERIFICATION_PHONE_NUMBER_ID?.trim();
  const number = env.WHATSAPP_VERIFICATION_NUMBER?.trim().replace(/^\+/, "");
  if (!phoneNumberId || !/^\d{1,30}$/.test(phoneNumberId) || !number || !/^[1-9]\d{7,14}$/.test(number)) return null;
  return { phoneNumberId, number };
}

/**
 * Where a definitive failure belongs: the whole account (expired token, locked or unpaid account,
 * unregistered number), the template used, or Direct Send not being enabled for the account.
 */
export type SendBlock = "connection" | "template" | "direct_send";
export type SendOutcome =
  | { outcome: "accepted"; providerMessageId: string }
  | { outcome: "retry" | "uncertain"; errorCode: string; errorDetail: string | null }
  | { outcome: "failed"; errorCode: string; errorDetail: string | null; block?: SendBlock };

/** Meta errors that mean the request was refused before sending, so a later retry is safe. */
const RETRYABLE = new Set([4, 80007, 130429, 131048, 131056]);
/** Account-level errors: auth, permissions, locked or restricted account, payment, unregistered number. */
const CONNECTION = new Set([3, 10, 190, 200, 368, 131005, 131031, 131042, 133010]);
/** Template-level errors: missing in this language, parameter mismatch, paused, disabled, policy. */
const TEMPLATE = new Set([132000, 132001, 132005, 132007, 132012, 132015, 132016]);

type GraphError = { code?: unknown; message?: unknown; error_subcode?: unknown; error_data?: { details?: unknown } };
const errorText = (error: GraphError | undefined) => {
  if (!error) return null;
  const parts = [error.message, error.error_data?.details].filter((part): part is string => typeof part === "string" && Boolean(part));
  return parts.length ? parts.join(" ").slice(0, 500) : null;
};

/** A message send. Never throws; an unknown result is uncertain, never assumed unsent. */
async function postMessage(sender: WhatsAppSender, payload: Record<string, unknown>, send: typeof fetch): Promise<SendOutcome> {
  const url = `https://graph.facebook.com/${sender.graphApiVersion}/${encodeURIComponent(sender.phoneNumberId)}/messages`;
  let response: Response;
  try {
    response = await send(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Bearer ${sender.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...payload }),
    });
  } catch {
    return { outcome: "uncertain", errorCode: "network", errorDetail: null };
  }
  const body = await response.json().catch(() => null) as { messages?: { id?: unknown }[]; error?: GraphError } | null;
  const id = body?.messages?.[0]?.id;
  if (response.ok && typeof id === "string" && id) return { outcome: "accepted", providerMessageId: id };
  const code = typeof body?.error?.code === "number" ? body.error.code : null;
  const detail = errorText(body?.error);
  if (response.ok || response.status >= 500) return { outcome: "uncertain", errorCode: `http_${response.status}`, errorDetail: detail };
  if (response.status === 429 || (code !== null && RETRYABLE.has(code))) return { outcome: "retry", errorCode: String(code ?? 429), errorDetail: detail };
  const block: SendBlock | undefined = code === null ? (response.status === 401 ? "connection" : undefined)
    : CONNECTION.has(code) ? "connection" : TEMPLATE.has(code) ? "template"
    : code === 100 && /direct send/i.test(detail ?? "") ? "direct_send" : undefined;
  return { outcome: "failed", errorCode: String(code ?? `http_${response.status}`), errorDetail: detail, ...(block ? { block } : {}) };
}

/**
 * Sends one approved template message. A list fills positional `{{1}}`…`{{n}}` parameters in order;
 * an object fills a named-parameter template, every entry carrying its `parameter_name`.
 */
export function sendTemplate(sender: WhatsAppSender, to: string, template: ParentTemplate, parameters: string[] | Record<string, string>, callbackData: string,
  send: typeof fetch = fetch): Promise<SendOutcome> {
  const body = Array.isArray(parameters)
    ? parameters.map(text => ({ type: "text", text }))
    : Object.entries(parameters).map(([parameter_name, text]) => ({ type: "text", parameter_name, text }));
  return postMessage(sender, {
    to: to.replace(/^\+/, ""), type: "template", biz_opaque_callback_data: callbackData,
    template: { name: template.name, language: { code: template.language }, components: [{ type: "body", parameters: body }] },
  }, send);
}

/**
 * Sends business-initiated utility text through Meta Direct Send (no pre-approved template; Meta
 * matches or generates one). Accounts without Direct Send get error 100, reported as `direct_send`.
 */
export function sendDirect(sender: WhatsAppSender, to: string, body: string, callbackData: string, send: typeof fetch = fetch): Promise<SendOutcome> {
  return postMessage(sender, {
    to: to.replace(/^\+/, ""), type: "text", text: { body: body.slice(0, 1024) }, category: "utility", biz_opaque_callback_data: callbackData,
  }, send);
}

export type GraphResult<T> = { ok: true; data: T } | { ok: false; code: string; detail: string | null; connection: boolean };

/** A Graph API read with `appsecret_proof` when the app secret is known (Meta rejects a wrong secret). */
async function graphGet<T>(sender: Omit<WhatsAppSender, "phoneNumberId">, path: string, query: Record<string, string>, appSecret: string | null,
  send: typeof fetch): Promise<GraphResult<T>> {
  const url = new URL(path.startsWith("https://") ? path : `https://graph.facebook.com/${sender.graphApiVersion}/${path}`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  if (appSecret) url.searchParams.set("appsecret_proof", createHmac("sha256", appSecret).update(sender.accessToken).digest("hex"));
  let response: Response;
  try {
    response = await send(url.toString(), { redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { authorization: `Bearer ${sender.accessToken}` } });
  } catch {
    return { ok: false, code: "network", detail: null, connection: false };
  }
  const body = await response.json().catch(() => null) as (T & { error?: GraphError }) | null;
  if (response.ok && body && !body.error) return { ok: true, data: body };
  const code = typeof body?.error?.code === "number" ? body.error.code : null;
  return { ok: false, code: String(code ?? `http_${response.status}`), detail: errorText(body?.error),
    connection: response.status < 500 && (code === null || code === 100 || CONNECTION.has(code)) };
}

export type AccountCheck = { displayPhone: string | null; verifiedName: string | null; quality: string | null; tokenExpiresAt: string | null };

/**
 * Verifies an own account: the token reads the phone number (with the app secret's proof), the
 * number belongs to the WhatsApp Business Account, and the token's expiry when Meta reports it.
 */
export async function checkAccount(sender: WhatsAppSender, businessAccountId: string, appSecret: string | null,
  send: typeof fetch = fetch): Promise<GraphResult<AccountCheck>> {
  const phone = await graphGet<{ display_phone_number?: unknown; verified_name?: unknown; quality_rating?: unknown }>(sender,
    encodeURIComponent(sender.phoneNumberId), { fields: "display_phone_number,verified_name,quality_rating" }, appSecret, send);
  if (!phone.ok) return phone;
  const numbers = await graphGet<{ data?: { id?: unknown }[] }>(sender, `${encodeURIComponent(businessAccountId)}/phone_numbers`, { fields: "id", limit: "100" }, appSecret, send);
  if (!numbers.ok) return numbers;
  if (!numbers.data.data?.some(entry => entry.id === sender.phoneNumberId)) {
    return { ok: false, code: "phone_not_in_account", detail: null, connection: true };
  }
  const debug = await graphGet<{ data?: { expires_at?: unknown } }>(sender, "debug_token", { input_token: sender.accessToken }, null, send);
  const expires = debug.ok && typeof debug.data.data?.expires_at === "number" && debug.data.data.expires_at > 0 ? new Date(debug.data.data.expires_at * 1000).toISOString() : null;
  const text = (value: unknown, max: number) => typeof value === "string" && value ? value.slice(0, max) : null;
  return { ok: true, data: {
    displayPhone: text(phone.data.display_phone_number, 40), verifiedName: text(phone.data.verified_name, 200),
    quality: text(phone.data.quality_rating, 40), tokenExpiresAt: expires,
  } };
}

export type AccountTemplate = {
  name: string; language: string; status: string; category: string;
  body: string;
  /** Positional `{{n}}` numbers in the body; named parameters make this null. */
  bodyParameters: number[] | null;
  /** Header or buttons that need their own send-time parameters (media, text variables, dynamic URLs). */
  needsExtraParameters: boolean;
};

type RawTemplate = { name?: unknown; language?: unknown; status?: unknown; category?: unknown; parameter_format?: unknown;
  components?: { type?: unknown; format?: unknown; text?: unknown; buttons?: { type?: unknown; url?: unknown }[] }[] };

function normalizeTemplate(raw: RawTemplate): AccountTemplate | null {
  if (typeof raw.name !== "string" || typeof raw.language !== "string") return null;
  const components = Array.isArray(raw.components) ? raw.components : [];
  const body = components.find(part => part.type === "BODY");
  const text = typeof body?.text === "string" ? body.text : "";
  const placeholders = [...text.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)].map(match => match[1]);
  const positional = raw.parameter_format !== "NAMED" && placeholders.every(value => /^\d+$/.test(value));
  const header = components.find(part => part.type === "HEADER");
  const headerVariable = header && (header.format !== "TEXT" || (typeof header.text === "string" && header.text.includes("{{")));
  const buttonVariable = components.some(part => part.type === "BUTTONS" && part.buttons?.some(button =>
    (button.type === "URL" && typeof button.url === "string" && button.url.includes("{{")) || button.type === "COPY_CODE" || button.type === "OTP" || button.type === "FLOW"));
  return {
    name: raw.name, language: raw.language, status: typeof raw.status === "string" ? raw.status : "UNKNOWN",
    category: typeof raw.category === "string" ? raw.category : "UNKNOWN", body: text.slice(0, 1024),
    bodyParameters: positional ? [...new Set(placeholders.map(Number))].sort((a, b) => a - b) : null,
    needsExtraParameters: Boolean(headerVariable || buttonVariable),
  };
}

/** Every template on a WhatsApp Business Account (up to 1,000), newest pages followed. */
export async function listTemplates(sender: Omit<WhatsAppSender, "phoneNumberId">, businessAccountId: string, appSecret: string | null,
  send: typeof fetch = fetch): Promise<GraphResult<AccountTemplate[]>> {
  const templates: AccountTemplate[] = [];
  let path = `${encodeURIComponent(businessAccountId)}/message_templates`;
  let query: Record<string, string> = { fields: "name,language,status,category,parameter_format,components", limit: "100" };
  for (let page = 0; page < 10; page++) {
    const result = await graphGet<{ data?: RawTemplate[]; paging?: { next?: unknown } }>(sender, path, query, appSecret, send);
    if (!result.ok) return result;
    for (const raw of result.data.data ?? []) {
      const template = normalizeTemplate(raw);
      if (template) templates.push(template);
    }
    const next = result.data.paging?.next;
    if (typeof next !== "string" || !next.startsWith("https://graph.facebook.com/")) break;
    // The next URL carries its own cursor and fields; the proof is re-added.
    const url = new URL(next);
    url.searchParams.delete("access_token");
    url.searchParams.delete("appsecret_proof");
    path = `${url.origin}${url.pathname}`;
    query = Object.fromEntries(url.searchParams);
  }
  return { ok: true, data: templates };
}

/** X-Hub-Signature-256 over the raw body. */
export function validSignature(appSecret: string, rawBody: string, header: string | null): boolean {
  const match = /^sha256=([0-9a-f]{64})$/i.exec(header ?? "");
  if (!match) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  return timingSafeEqual(expected, Buffer.from(match[1], "hex"));
}

export type InboundText = {
  messageId: string;
  /** The receiving business number's Cloud API id (`metadata.phone_number_id`). */
  phoneNumberId: string;
  /** Sender's WhatsApp number as international digits (`from`). */
  from: string;
  sentAt: Date;
  body: string;
};

/** Inbound text messages from a webhook payload. Statuses, other message types and malformed items are skipped. */
export function inboundTexts(payload: unknown): InboundText[] {
  const messages: InboundText[] = [];
  const entries = (payload as { entry?: unknown })?.entry;
  if (!Array.isArray(entries)) return messages;
  for (const entry of entries) for (const change of (entry as { changes?: unknown[] })?.changes ?? []) {
    const value = (change as { field?: unknown; value?: { metadata?: { phone_number_id?: unknown }; messages?: unknown } })?.value;
    if ((change as { field?: unknown }).field !== "messages" || !Array.isArray(value?.messages)) continue;
    const phoneNumberId = value.metadata?.phone_number_id;
    if (typeof phoneNumberId !== "string" || !phoneNumberId) continue;
    for (const raw of value.messages) {
      const item = raw as { id?: unknown; from?: unknown; timestamp?: unknown; type?: unknown; text?: { body?: unknown } };
      if (item.type !== "text" || typeof item.id !== "string" || !item.id || item.id.length > 200) continue;
      if (typeof item.from !== "string" || !/^[1-9]\d{7,14}$/.test(item.from)) continue;
      const seconds = typeof item.timestamp === "string" && /^\d{1,12}$/.test(item.timestamp) ? Number(item.timestamp) : NaN;
      if (!Number.isFinite(seconds) || typeof item.text?.body !== "string") continue;
      messages.push({ messageId: item.id, phoneNumberId, from: item.from, sentAt: new Date(seconds * 1000), body: item.text.body.slice(0, 4096) });
    }
  }
  return messages;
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

export type TemplateStatusEvent = { name: string; language: string; event: string; reason: string | null };

/** `message_template_status_update` changes (approved, paused, disabled, rejected, deleted, …). */
export function templateStatusEvents(payload: unknown): TemplateStatusEvent[] {
  const events: TemplateStatusEvent[] = [];
  const entries = (payload as { entry?: unknown })?.entry;
  if (!Array.isArray(entries)) return events;
  for (const entry of entries) for (const change of (entry as { changes?: unknown[] })?.changes ?? []) {
    const item = change as { field?: unknown; value?: { event?: unknown; message_template_name?: unknown; message_template_language?: unknown; reason?: unknown } };
    if (item.field !== "message_template_status_update" || !item.value) continue;
    const { event, message_template_name: name, message_template_language: language, reason } = item.value;
    if (typeof event !== "string" || typeof name !== "string" || typeof language !== "string") continue;
    events.push({ name, language, event, reason: typeof reason === "string" && reason !== "NONE" ? reason.slice(0, 100) : null });
  }
  return events;
}
