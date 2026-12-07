import "@tanstack/react-start/server-only";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { publicEnv } from "@/lib/env/public";
import { sendTemplate, statusEvents, validSignature, whatsappConfig, type WhatsAppConfig } from "@/lib/messaging/whatsapp";
import type { Database } from "@/lib/supabase/database.types";

import { templateParameters, type MessageContent, type MessageKind } from "./templates";

/**
 * Trusted parent-message dispatch. The database leases due messages and rechecks settings,
 * the current parent phone, archival and development restrictions; this sends and reports outcomes.
 * Nothing is logged: messages contain student information and phone numbers.
 */
function serviceDb() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return key ? createClient<Database>(publicEnv.supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}

const claimSchema = z.array(z.object({
  messageId: z.guid(), attemptId: z.guid(), phone: z.string(),
  kind: z.enum(["absence", "absence_correction", "recovery", "result", "result_correction"]),
  content: z.record(z.string(), z.unknown()),
}));

/** One leased batch. Returns how many messages were claimed (0 when idle or unconfigured). */
export async function dispatchParentMessages(limit = 20, config: WhatsAppConfig | null = whatsappConfig(), send: typeof fetch = fetch): Promise<number> {
  const db = serviceDb();
  if (!config || !db) return 0;
  let batch: z.infer<typeof claimSchema>;
  try {
    const { data, error } = await db.rpc("claim_parent_messages", { p_limit: limit, p_allowed_phones: config.testRecipients ?? undefined });
    if (error) return 0;
    batch = claimSchema.parse(data);
  } catch { return 0; }
  await Promise.all(batch.map(async (entry) => {
    const kind = entry.kind as MessageKind;
    const result = await sendTemplate(config, entry.phone, config.templates[kind], templateParameters(kind, entry.content as MessageContent), entry.attemptId, send);
    // A lost report leaves the lease to expire, which records the attempt as uncertain.
    // PostgREST requires every named argument. The generated RPC types omit SQL nullability.
    await db.rpc("complete_parent_message_attempt", {
      p_attempt_id: entry.attemptId, p_outcome: result.outcome,
      p_provider_message_id: result.outcome === "accepted" ? result.providerMessageId : null,
      p_error_code: result.outcome === "accepted" ? null : result.errorCode,
      p_error_detail: result.outcome === "accepted" ? null : result.errorDetail ?? null,
    } as Database["public"]["Functions"]["complete_parent_message_attempt"]["Args"]).then(() => undefined, () => undefined);
  }));
  return batch.length;
}

export async function runParentMessageDispatch(rounds = 5, limit = 20) {
  let claimed = 0;
  for (let round = 0; round < rounds; round++) {
    const count = await dispatchParentMessages(limit);
    claimed += count;
    if (count < limit) break;
  }
  return claimed;
}

/** GET: Meta's subscription handshake. */
export function webhookVerification(request: Request, config: WhatsAppConfig | null = whatsappConfig()): Response {
  const url = new URL(request.url);
  if (!config || url.searchParams.get("hub.mode") !== "subscribe" || url.searchParams.get("hub.verify_token") !== config.verifyToken) {
    return new Response(null, { status: 403 });
  }
  return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
}

/** POST: signed status events, each processed once. A failed write answers 500 so Meta redelivers. */
export async function webhookEvents(request: Request, config: WhatsAppConfig | null = whatsappConfig()): Promise<Response> {
  const db = serviceDb();
  if (!config || !db) return new Response(null, { status: 503 });
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > 1_000_000) return new Response(null, { status: 413 });
  const raw = await request.text();
  if (raw.length > 1_000_000 || !validSignature(config.appSecret, raw, request.headers.get("x-hub-signature-256"))) return new Response(null, { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return new Response(null, { status: 400 }); }
  for (const event of statusEvents(payload)) {
    const { error } = await db.rpc("record_parent_message_status", {
      p_event_key: event.eventKey, p_provider_message_id: event.providerMessageId, p_attempt_id: event.attemptId ?? null,
      p_status: event.status, p_error_code: event.errorCode ?? null, p_error_detail: event.errorDetail ?? null,
    } as Database["public"]["Functions"]["record_parent_message_status"]["Args"]);
    if (error) return new Response(null, { status: 500 });
  }
  return new Response(null, { status: 200 });
}
