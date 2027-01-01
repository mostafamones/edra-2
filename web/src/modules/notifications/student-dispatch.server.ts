import "@tanstack/react-start/server-only";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { publicEnv } from "@/lib/env/public";
import type { Database } from "@/lib/supabase/database.types";
import { createStudentPushSenderFromEnv } from "./native-push.server";

/**
 * Trusted native push delivery dispatcher for Edra Student.
 *
 * The database leases due outbox rows (`claim_student_notification_deliveries`) filtered to the
 * currently configured providers and rechecks current preferences, read state, withdrawal, and
 * active student membership before returning a safe payload (never exposing marks). External
 * APNs/FCM transport lives in `native-push.server.ts` behind the `StudentPushSender` adapter;
 * when a provider is unconfigured, its queued deliveries remain pending rather than being skipped.
 */

export type StudentPushProvider = "apns" | "fcm" | "expo";

export const claimedStudentDeliverySchema = z.object({
  deliveryId: z.guid(),
  platform: z.enum(["ios", "android"]),
  provider: z.enum(["apns", "fcm", "expo"]),
  token: z.string(),
  category: z.enum(["classes", "assignments", "exams", "announcements"]),
  title: z.string(),
  body: z.string(),
  academyName: z.string(),
  deepLink: z.string(),
});
export type ClaimedStudentDelivery = z.infer<typeof claimedStudentDeliverySchema>;

export type StudentPushOutcome = {
  outcome: "sent" | "gone" | "retry" | "skipped" | "failed";
  status: number | null;
  retryAfter: number | null;
};

export interface StudentPushSender {
  readonly configured: boolean;
  /**
   * Providers this sender can actively deliver. When supplied, only deliveries for these
   * providers are claimed so unconfigured providers stay pending without losing deliveries.
   */
  readonly providers?: readonly StudentPushProvider[];
  send(delivery: ClaimedStudentDelivery): Promise<StudentPushOutcome>;
}

function serviceDb() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return key && publicEnv.supabaseUrl
    ? createClient<Database>(publicEnv.supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;
}

type DispatchDb = {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
};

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

/** One leased batch. Returns how many deliveries were claimed (0 when idle or unconfigured). */
export async function dispatchStudentNotifications(
  limit = 20,
  sender?: StudentPushSender,
  dbOverride?: DispatchDb | null,
): Promise<number> {
  const activeSender = sender ?? createStudentPushSenderFromEnv();
  if (!activeSender.configured || (activeSender.providers !== undefined && activeSender.providers.length === 0)) {
    return 0;
  }
  const db = dbOverride === undefined ? serviceDb() : dbOverride;
  if (!db) return 0;

  let batch: ClaimedStudentDelivery[];
  try {
    const rpcCall = db.rpc as unknown as DispatchDb["rpc"];
    const claimArgs: Record<string, unknown> = { p_limit: limit };
    if (activeSender.providers !== undefined) {
      claimArgs.p_providers = [...activeSender.providers];
    }
    const { data, error } = await rpcCall("claim_student_notification_deliveries", claimArgs);
    if (error) return 0;
    batch = z.array(claimedStudentDeliverySchema).parse(data);
  } catch {
    return 0;
  }
  if (batch.length === 0) return 0;

  const outcomes = await mapBounded(batch, MAX_OUTBOUND_CONCURRENCY, async (entry) => {
    let result: StudentPushOutcome;
    try {
      result = await activeSender.send(entry);
    } catch {
      result = { outcome: "failed", status: null, retryAfter: null };
    }
    return {
      delivery_id: entry.deliveryId,
      outcome: result.outcome,
      status: result.status,
      retry_after: result.retryAfter,
    };
  });
  const rpcCall = db.rpc as unknown as DispatchDb["rpc"];
  const batched = await rpcCall("complete_student_notification_deliveries_batch", { p_results: outcomes })
    .then((r) => r, () => ({ data: null, error: true }));
  if (!batched.error && typeof batched.data === "number") return batch.length;

  await Promise.all(outcomes.map((item) =>
    rpcCall("complete_student_notification_delivery", {
      p_delivery_id: item.delivery_id,
      p_outcome: item.outcome,
      p_status: item.status,
      p_retry_after: item.retry_after,
    }).then(() => undefined, () => undefined),
  ));

  return batch.length;
}

export const dueGenerationSummarySchema = z.object({
  classReminders: z.number().int().min(0),
  assignmentsDue: z.number().int().min(0),
  examsOpening: z.number().int().min(0),
  examsClosing: z.number().int().min(0),
  total: z.number().int().min(0),
});
export type DueGenerationSummary = z.infer<typeof dueGenerationSummarySchema>;

/**
 * Generates due time-based student notifications (Cairo-timed class reminders honoring
 * `student_preferences.class_reminder_minutes`, assignments due today, exams opening,
 * and multi-day exams closing today). Bounded per cron tick and idempotent via
 * `unique(record_id, kind, source_key)`.
 */
export async function runStudentNotificationSchedule(
  limit = 200,
  nowIso?: string,
  dbOverride?: { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> } | null,
): Promise<{ idle: boolean; summary: DueGenerationSummary }> {
  const empty: DueGenerationSummary = { classReminders: 0, assignmentsDue: 0, examsOpening: 0, examsClosing: 0, total: 0 };
  const db = dbOverride === undefined ? serviceDb() : dbOverride;
  if (!db) return { idle: true, summary: empty };
  try {
    const rpcCall = db.rpc as unknown as (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
    const args: Record<string, unknown> = { p_limit: limit };
    if (nowIso !== undefined) args.p_now = nowIso;
    const { data, error } = await rpcCall("generate_due_student_notifications", args);
    if (error) return { idle: true, summary: empty };
    const parsed = dueGenerationSummarySchema.safeParse(data);
    return parsed.success ? { idle: false, summary: parsed.data } : { idle: true, summary: empty };
  } catch {
    return { idle: true, summary: empty };
  }
}

/** Scheduled cron and post-command entry: up to `rounds` bounded batches using configured env providers. */
export async function runStudentNotificationDispatch(
  rounds = 5,
  limit = 20,
  sender?: StudentPushSender,
  dbOverride?: DispatchDb | null,
) {
  const activeSender = sender ?? createStudentPushSenderFromEnv();
  if (!activeSender.configured || (activeSender.providers !== undefined && activeSender.providers.length === 0)) {
    return 0;
  }
  const db = dbOverride === undefined ? serviceDb() : dbOverride;
  if (!db) return 0;
  let claimed = 0;
  for (let round = 0; round < rounds; round++) {
    const count = await dispatchStudentNotifications(limit, activeSender, db as unknown as DispatchDb);
    claimed += count;
    if (count < limit) break;
  }
  return claimed;
}
