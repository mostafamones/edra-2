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

const MAX_OUTBOUND_CONCURRENCY = 6;

async function mapBounded<T, R>(items: readonly T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx]!);
    }
  });
  await Promise.all(workers);
  return results;
}

/** One leased batch. Returns how many messages were claimed (0 when idle or unconfigured). */
export async function dispatchParentMessages(
  limit = 20,
  config: WhatsAppConfig | null = whatsappConfig(),
  send: typeof fetch = fetch,
  dbOverride?: ReturnType<typeof serviceDb>,
): Promise<number> {
  const db = dbOverride === undefined ? serviceDb() : dbOverride;
  if (!config || !db) return 0;
  let batch: z.infer<typeof claimSchema>;
  try {
    const { data, error } = await db.rpc("claim_parent_messages", { p_limit: limit, p_allowed_phones: config.testRecipients ?? undefined });
    if (error) return 0;
    batch = claimSchema.parse(data);
  } catch { return 0; }
  if (batch.length === 0) return 0;
  const outcomes = await mapBounded(batch, MAX_OUTBOUND_CONCURRENCY, async (entry) => {
    const kind = entry.kind as MessageKind;
    const result = await sendTemplate(config, entry.phone, config.templates[kind], templateParameters(kind, entry.content as MessageContent), entry.attemptId, send);
    return {
      attempt_id: entry.attemptId,
      outcome: result.outcome,
      provider_message_id: result.outcome === "accepted" ? result.providerMessageId : null,
      error_code: result.outcome === "accepted" ? null : result.errorCode,
      error_detail: result.outcome === "accepted" ? null : result.errorDetail ?? null,
    };
  });
  const batched = await (db as unknown as {
    rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
  }).rpc("complete_parent_message_attempts_batch", { p_results: outcomes }).then((r) => r, () => ({ data: null, error: true }));
  if (!batched.error && typeof batched.data === "number") return batch.length;
  await Promise.all(outcomes.map((item) =>
    db.rpc("complete_parent_message_attempt", {
      p_attempt_id: item.attempt_id,
      p_outcome: item.outcome,
      p_provider_message_id: item.provider_message_id,
      p_error_code: item.error_code,
      p_error_detail: item.error_detail,
    } as Database["public"]["Functions"]["complete_parent_message_attempt"]["Args"]).then(() => undefined, () => undefined),
  ));
  return batch.length;
}

export async function runParentMessageDispatch(rounds = 5, limit = 20) {
  const config = whatsappConfig();
  const db = serviceDb();
  if (!config || !db) return 0;
  let claimed = 0;
  for (let round = 0; round < rounds; round++) {
    const count = await dispatchParentMessages(limit, config, fetch, db);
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
  // Prefer single batched RPC for multi-event Meta webhook payloads; fall back to serial writes if un-migrated.
  const batched = await (db as unknown as {
    rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
  }).rpc("record_parent_message_statuses_batch", {
    p_events: events.map((event) => ({
      event_key: event.eventKey,
      provider_message_id: event.providerMessageId,
      attempt_id: event.attemptId ?? null,
      status: event.status,
      error_code: event.errorCode ?? null,
      error_detail: event.errorDetail ?? null,
    })),
  });
  if (!batched.error && typeof batched.data === "number") return true;
  if (batched.error && batched.error.code !== "PGRST202") return false;
  for (const event of events) {
    const { error } = await db.rpc("record_parent_message_status", {
      p_event_key: event.eventKey, p_provider_message_id: event.providerMessageId, p_attempt_id: event.attemptId ?? null,
      p_status: event.status, p_error_code: event.errorCode ?? null, p_error_detail: event.errorDetail ?? null,
    } as Database["public"]["Functions"]["record_parent_message_status"]["Args"]);
    if (error) return false;
  }
  return true;
}
