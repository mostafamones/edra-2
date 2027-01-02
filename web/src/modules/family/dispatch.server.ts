import "@tanstack/react-start/server-only";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { publicEnv } from "@/lib/env/public";
import {
  checkAccount, graphApiVersion, listTemplates, sendDirect, sendTemplate, statusEvents, templateStatusEvents, whatsappConfig,
  type SendOutcome, type WhatsAppConfig, type WhatsAppSender,
} from "@/lib/messaging/whatsapp";
import type { Database } from "@/lib/supabase/database.types";

import { templateProblem, USABLE_TEMPLATE_EVENTS } from "./compatibility";
import { libraryOption, MESSAGE_KINDS, placeholders, renderBody, wordingFor } from "./library";
import { templateParameters, templateValues, type MessageContent } from "./templates";

/**
 * Trusted parent-message dispatch. The database leases due messages and rechecks the current
 * parent phone, archival, development restrictions and each academy's sender readiness; this sends
 * from Edra's sender or the academy's own account and reports outcomes. Nothing is logged: messages
 * contain student information and phone numbers, and own-account tokens are secrets.
 */
export function serviceDb() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return key ? createClient<Database>(publicEnv.supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}

const kind = z.enum(MESSAGE_KINDS);
const claimSchema = z.array(z.object({
  messageId: z.guid(), attemptId: z.guid(), academyId: z.guid(), sender: z.enum(["edra", "own"]), phone: z.string(),
  kind, content: z.record(z.string(), z.unknown()),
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

const choiceSchema = z.object({
  edraOption: z.number().int(), ownName: z.string().nullable(), ownLanguage: z.string().nullable(), ownStatus: z.enum(["approved", "problem"]).nullable(),
});
export const senderRowSchema = z.object({
  academyId: z.guid(), provider: z.enum(["edra", "own"]), language: z.enum(["ar", "en"]), directSend: z.boolean(),
  phoneNumberId: z.string().nullable(), businessAccountId: z.string().nullable(), accessToken: z.string().nullable(),
  choices: z.record(z.string(), choiceSchema),
});
export type SenderRow = z.infer<typeof senderRowSchema>;

/** Sending configuration (with decrypted own-account tokens) for these academies. Service role only. */
export async function loadSenders(db: NonNullable<ReturnType<typeof serviceDb>>, academyIds: string[]): Promise<Map<string, SenderRow> | null> {
  const { data, error } = await db.rpc("parent_message_senders_for", { p_academy_ids: academyIds });
  const parsed = z.array(senderRowSchema).safeParse(data);
  return error || !parsed.success ? null : new Map(parsed.data.map(row => [row.academyId, row]));
}

/** The own account as a Graph API sender, or null when it isn't connected. */
export function ownSender(row: SenderRow | undefined, version: string): (WhatsAppSender & { businessAccountId: string }) | null {
  return row?.phoneNumberId && row.accessToken && row.businessAccountId
    ? { phoneNumberId: row.phoneNumberId, accessToken: row.accessToken, businessAccountId: row.businessAccountId, graphApiVersion: version }
    : null;
}

type Claimed = z.infer<typeof claimSchema>[number];

async function sendOne(entry: Claimed, row: SenderRow | undefined, edra: WhatsAppConfig | null, version: string, send: typeof fetch): Promise<SendOutcome> {
  const language = row?.language ?? "en";
  const choice = row?.choices[entry.kind];
  const content = entry.content as MessageContent;
  const parameters = templateParameters(entry.kind, content, language);
  const values = templateValues(entry.kind, content, language);
  // The arrival version (with {{time}}) after a QR check-in; own templates keep their fixed parameters.
  const wording = wordingFor(libraryOption(entry.kind, choice?.edraOption), values);
  if (entry.sender === "edra") {
    if (!edra) return { outcome: "retry", errorCode: "not_configured", errorDetail: null };
    const named = Object.fromEntries(placeholders(wording[language]).map(name => [name, values[name]]));
    return sendTemplate(edra, entry.phone, { name: wording.name, language }, named, entry.attemptId, send);
  }
  const own = ownSender(row, version);
  if (!own) return { outcome: "failed", errorCode: "not_connected", errorDetail: null, block: "connection" };
  if (row!.directSend) return sendDirect(own, entry.phone, renderBody(wording[language], values), entry.attemptId, send);
  if (!choice?.ownName || !choice.ownLanguage || choice.ownStatus !== "approved") {
    return { outcome: "failed", errorCode: "no_template", errorDetail: null, block: "template" };
  }
  return sendTemplate(own, entry.phone, { name: choice.ownName, language: choice.ownLanguage }, parameters, entry.attemptId, send);
}

/** One leased batch. Returns how many messages were claimed (0 when idle or unconfigured). */
export async function dispatchParentMessages(
  limit = 20,
  edra: WhatsAppConfig | null = whatsappConfig(),
  send: typeof fetch = fetch,
  dbOverride?: ReturnType<typeof serviceDb>,
): Promise<number> {
  const db = dbOverride === undefined ? serviceDb() : dbOverride;
  const version = graphApiVersion();
  if (!db || !version) return 0;
  let batch: z.infer<typeof claimSchema>;
  try {
    const { data, error } = await db.rpc("claim_parent_messages", { p_limit: limit, p_allowed_phones: edra?.testRecipients ?? undefined, p_edra: Boolean(edra) });
    if (error) return 0;
    batch = claimSchema.parse(data);
  } catch { return 0; }
  if (!batch.length) return 0;
  // Without sender configuration nothing is sent: each attempt is a safe retry, never a guessed sender.
  const senders = await loadSenders(db, [...new Set(batch.map(entry => entry.academyId))]).catch(() => null);
  const outcomes = await mapBounded(batch, MAX_OUTBOUND_CONCURRENCY, async (entry) => {
    const result: SendOutcome = senders
      ? await sendOne(entry, senders.get(entry.academyId), edra, version, send)
      : { outcome: "retry", errorCode: "sender_unavailable", errorDetail: null };
    return {
      attempt_id: entry.attemptId,
      outcome: result.outcome,
      provider_message_id: result.outcome === "accepted" ? result.providerMessageId : null,
      error_code: result.outcome === "accepted" ? null : result.errorCode,
      error_detail: result.outcome === "accepted" ? null : result.errorDetail ?? null,
      block: result.outcome === "failed" ? result.block ?? null : null,
    };
  });
  const batched = await (db as unknown as {
    rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
  }).rpc("complete_parent_message_attempts_batch", { p_results: outcomes }).then((r) => r, () => ({ data: null, error: true }));
  if (!batched.error && typeof batched.data === "number") return batch.length;
  await Promise.all(outcomes.map((item) =>
    // A lost report leaves the lease to expire, which records the attempt as uncertain.
    // PostgREST requires every named argument. The generated RPC types omit SQL nullability.
    db.rpc("complete_parent_message_attempt", {
      p_attempt_id: item.attempt_id, p_outcome: item.outcome,
      p_provider_message_id: item.provider_message_id,
      p_error_code: item.error_code,
      p_error_detail: item.error_detail,
      p_block: item.block,
    } as Database["public"]["Functions"]["complete_parent_message_attempt"]["Args"]).then(() => undefined, () => undefined),
  ));
  return batch.length;
}

export async function runParentMessageDispatch(rounds = 5, limit = 20) {
  const edra = whatsappConfig();
  const db = serviceDb();
  if (!db) return 0;
  let claimed = 0;
  for (let round = 0; round < rounds; round++) {
    const count = await dispatchParentMessages(limit, edra, fetch, db);
    claimed += count;
    if (count < limit) break;
  }
  return claimed;
}

/**
 * Re-checks one own account against Meta: the connection (token, number, account) and each chosen
 * template (still approved and compatible). Network failures record nothing. Returns false when the
 * check could not run.
 */
export async function checkParentSender(academyId: string, send: typeof fetch = fetch): Promise<boolean> {
  const db = serviceDb();
  const version = graphApiVersion();
  if (!db || !version) return false;
  const row = (await loadSenders(db, [academyId]))?.get(academyId);
  const own = ownSender(row, version);
  if (!row || !own) return false;
  const account = await checkAccount(own, own.businessAccountId, null, send);
  if (!account.ok && !account.connection) return false;
  await db.rpc("record_parent_sender_check", {
    p_academy_id: academyId, p_ok: account.ok, p_code: account.ok ? null : account.code, p_detail: account.ok ? null : account.detail,
    p_display_phone: account.ok ? account.data.displayPhone : null, p_verified_name: account.ok ? account.data.verifiedName : null,
    p_quality: account.ok ? account.data.quality : null,
  } as Database["public"]["Functions"]["record_parent_sender_check"]["Args"]);
  if (!account.ok) return true;
  const templates = await listTemplates(own, own.businessAccountId, null, send);
  if (!templates.ok) return true;
  for (const kindName of MESSAGE_KINDS) {
    const choice = row.choices[kindName];
    if (!choice?.ownName || !choice.ownLanguage) continue;
    const problem = templateProblem(templates.data.find(entry => entry.name === choice.ownName && entry.language === choice.ownLanguage), kindName);
    await db.rpc("record_parent_template_status", {
      p_academy_id: academyId, p_name: choice.ownName, p_language: choice.ownLanguage, p_usable: problem === null, p_problem: problem,
    } as Database["public"]["Functions"]["record_parent_template_status"]["Args"]);
  }
  return true;
}

/** Scheduled: own accounts due a check (daily, hourly while paused). */
export async function runParentSenderChecks(limit = 10) {
  const db = serviceDb();
  if (!db) return 0;
  const { data, error } = await db.rpc("parent_senders_due_check", { p_limit: limit });
  if (error || !Array.isArray(data)) return 0;
  for (const academyId of data) await checkParentSender(academyId).catch(() => false);
  return data.length;
}

/**
 * Webhook consumer: records each message status event once. Returns false when a write failed so the
 * webhook answers 500 and Meta redelivers. Needs only the service key, not outbound configuration,
 * so late statuses are still recorded after dispatch is switched off. With `academyId` (an own
 * account's webhook) only that academy's own-sender attempts match, and template status changes for
 * its chosen templates are recorded.
 */
export async function recordParentMessageStatuses(payload: unknown, academyId: string | null = null): Promise<boolean> {
  const events = statusEvents(payload);
  const templateEvents = academyId ? templateStatusEvents(payload) : [];
  if (!events.length && !templateEvents.length && !academyId) return true;
  const db = serviceDb();
  if (!db) return false;
  if (events.length) {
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
        academy_id: academyId,
      })),
    });
    if (batched.error && batched.error.code !== "PGRST202") return false;
    if (batched.error || typeof batched.data !== "number") {
      for (const event of events) {
        const { error } = await db.rpc("record_parent_message_status", {
          p_event_key: event.eventKey, p_provider_message_id: event.providerMessageId, p_attempt_id: event.attemptId ?? null,
          p_status: event.status, p_error_code: event.errorCode ?? null, p_error_detail: event.errorDetail ?? null, p_academy_id: academyId,
        } as Database["public"]["Functions"]["record_parent_message_status"]["Args"]);
        if (error) return false;
      }
    }
  }
  if (!academyId) return true;
  for (const event of templateEvents) {
    const { error } = await db.rpc("record_parent_template_status", {
      p_academy_id: academyId, p_name: event.name, p_language: event.language,
      p_usable: USABLE_TEMPLATE_EVENTS.has(event.event), p_problem: event.event.toLowerCase().slice(0, 100),
    } as Database["public"]["Functions"]["record_parent_template_status"]["Args"]);
    if (error) return false;
  }
  const { error } = await db.rpc("record_parent_message_webhook", { p_academy_id: academyId });
  return !error;
}

const webhookSenderSchema = z.object({ academyId: z.guid(), appSecret: z.string().min(1), verifyToken: z.string().min(1) });

/** The own account behind a per-academy webhook key: its academy, app secret and verify token. Null when unknown. */
export async function ownWebhookSender(key: string) {
  if (!/^[0-9a-f]{64}$/.test(key)) return null;
  const db = serviceDb();
  if (!db) return null;
  const { data, error } = await db.rpc("parent_message_webhook_sender", { p_key: key });
  const parsed = webhookSenderSchema.safeParse(data);
  return error || !parsed.success ? null : parsed.data;
}
