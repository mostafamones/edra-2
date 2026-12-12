import "@tanstack/react-start/server-only";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { publicEnv } from "@/lib/env/public";
import { sendTemplate, statusEvents, whatsappConfig, type WhatsAppConfig } from "@/lib/messaging/whatsapp";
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

/**
 * Webhook consumer: records each message status event once. Returns false when a write failed so the
 * webhook answers 500 and Meta redelivers. Needs only the service key, not outbound configuration,
 * so late statuses are still recorded after dispatch is switched off.
 */
export async function recordParentMessageStatuses(payload: unknown): Promise<boolean> {
  const events = statusEvents(payload);
  if (!events.length) return true;
  const db = serviceDb();
  if (!db) return false;
  for (const event of events) {
    const { error } = await db.rpc("record_parent_message_status", {
      p_event_key: event.eventKey, p_provider_message_id: event.providerMessageId, p_attempt_id: event.attemptId ?? null,
      p_status: event.status, p_error_code: event.errorCode ?? null, p_error_detail: event.errorDetail ?? null,
    } as Database["public"]["Functions"]["record_parent_message_status"]["Args"]);
    if (error) return false;
  }
  return true;
}
