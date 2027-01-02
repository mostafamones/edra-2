import "@tanstack/react-start/server-only";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { publicEnv } from "@/lib/env/public";
import type { Database } from "@/lib/supabase/database.types";
import { createStaffPushSenderFromEnv } from "./native-push.server";
import type { StudentPushOutcome, StudentPushProvider } from "./student-dispatch.server";
import { notificationLine } from "./text";
import { notificationItemSchema, type NotificationItem } from "./validation";

/**
 * Trusted native push dispatch for the staff app (concern notifications). The database leases due
 * deliveries (`claim_staff_notification_deliveries`) and judges each against CURRENT participation,
 * membership identity, read state, message deletion, mute, focus and the recipient's staff push
 * preferences; this only formats, sends and reports outcomes. Deliveries for unconfigured providers
 * stay pending (fail closed).
 */

const claimSchema = z.array(z.object({
  deliveryId: z.guid(),
  platform: z.enum(["ios", "android"]),
  provider: z.enum(["apns", "fcm", "expo"]),
  token: z.string(),
  notification: notificationItemSchema,
}));
type Claimed = z.infer<typeof claimSchema>[number];

/** Display text and opening data for one staff device; never storage paths or other recipients. */
export type StaffPushMessage = {
  deliveryId: string;
  platform: "ios" | "android";
  provider: StudentPushProvider;
  token: string;
  title: string;
  body: string;
  kind: NotificationItem["kind"];
  academyId: string;
  concernId: string;
  notificationId: string;
  messageId: string | null;
};

export interface StaffPushSender {
  readonly configured: boolean;
  /** Providers this sender can deliver; only their deliveries are claimed. */
  readonly providers?: readonly StudentPushProvider[];
  send(message: StaffPushMessage): Promise<StudentPushOutcome>;
}

type DispatchDb = {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
};

const clip = (value: string, max: number) => value.length > max ? `${value.slice(0, max - 1)}…` : value;

/** Same title and line as the browser push (`pushMessage`): current concern title, actor and message preview. */
export function staffPushMessage({ deliveryId, platform, provider, token, notification: item }: Claimed): StaffPushMessage {
  return {
    deliveryId, platform, provider, token,
    title: clip(item.concernTitle, 120),
    body: clip(notificationLine(item), 240),
    kind: item.kind,
    academyId: item.academyId,
    concernId: item.concernId,
    notificationId: item.id,
    messageId: item.messageId,
  };
}

function serviceDb(): DispatchDb | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return key && publicEnv.supabaseUrl
    ? createClient<Database>(publicEnv.supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } }) as unknown as DispatchDb
    : null;
}

const idle = (sender: StaffPushSender) => !sender.configured || (sender.providers !== undefined && sender.providers.length === 0);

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
export async function dispatchStaffNotifications(limit = 20, sender?: StaffPushSender, dbOverride?: DispatchDb | null): Promise<number> {
  const activeSender = sender ?? createStaffPushSenderFromEnv();
  if (idle(activeSender)) return 0;
  const db = dbOverride === undefined ? serviceDb() : dbOverride;
  if (!db) return 0;

  let batch: Claimed[];
  try {
    const args: Record<string, unknown> = { p_limit: limit };
    if (activeSender.providers !== undefined) args.p_providers = [...activeSender.providers];
    const { data, error } = await db.rpc("claim_staff_notification_deliveries", args);
    if (error) return 0;
    batch = claimSchema.parse(data);
  } catch {
    return 0;
  }
  if (batch.length === 0) return 0;

  const outcomes = await mapBounded(batch, MAX_OUTBOUND_CONCURRENCY, async (entry) => {
    let result: StudentPushOutcome;
    try {
      result = await activeSender.send(staffPushMessage(entry));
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
  const batched = await db.rpc("complete_staff_notification_deliveries_batch", { p_results: outcomes })
    .then((r) => r, () => ({ data: null, error: true }));
  if (!batched.error && typeof batched.data === "number") return batch.length;

  await Promise.all(outcomes.map((item) =>
    // A lost report leaves the lease to expire; the next run retries within the attempt limit.
    db.rpc("complete_staff_notification_delivery", {
      p_delivery_id: item.delivery_id,
      p_outcome: item.outcome,
      p_status: item.status,
      p_retry_after: item.retry_after,
    }).then(() => undefined, () => undefined),
  ));

  return batch.length;
}

/** Scheduled and post-command entry: up to `rounds` full batches, reusing one service client. */
export async function runStaffNotificationDispatch(rounds = 5, limit = 20, sender?: StaffPushSender, dbOverride?: DispatchDb | null) {
  const activeSender = sender ?? createStaffPushSenderFromEnv();
  if (idle(activeSender)) return 0;
  const db = dbOverride === undefined ? serviceDb() : dbOverride;
  if (!db) return 0;
  let claimed = 0;
  for (let round = 0; round < rounds; round++) {
    const count = await dispatchStaffNotifications(limit, activeSender, db);
    claimed += count;
    if (count < limit) break;
  }
  return claimed;
}
