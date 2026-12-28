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

  await Promise.all(batch.map(async (entry) => {
    let result: StudentPushOutcome;
    try {
      result = await activeSender.send(staffPushMessage(entry));
    } catch {
      result = { outcome: "failed", status: null, retryAfter: null };
    }
    // A lost report leaves the lease to expire; the next run retries within the attempt limit.
    await db.rpc("complete_staff_notification_delivery", {
      p_delivery_id: entry.deliveryId,
      p_outcome: result.outcome,
      p_status: result.status,
      p_retry_after: result.retryAfter,
    }).then(() => undefined, () => undefined);
  }));

  return batch.length;
}

/** Scheduled and post-command entry: up to `rounds` full batches. */
export async function runStaffNotificationDispatch(rounds = 5, limit = 20, sender?: StaffPushSender, dbOverride?: DispatchDb | null) {
  const activeSender = sender ?? createStaffPushSenderFromEnv();
  if (idle(activeSender)) return 0;
  let claimed = 0;
  for (let round = 0; round < rounds; round++) {
    const count = await dispatchStaffNotifications(limit, activeSender, dbOverride);
    claimed += count;
    if (count < limit) break;
  }
  return claimed;
}
