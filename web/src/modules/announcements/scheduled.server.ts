import "@tanstack/react-start/server-only";

import { createClient } from "@supabase/supabase-js";

import { publicEnv } from "@/lib/env/public";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Worker cron entry (every minute): publishes due scheduled and held announcements and deletes withdrawn announcements
 * 5 minutes after withdrawal. The database claims each due row with
 * `for update skip locked`, rechecks the scheduling account's authority, instructor scope and the audience against
 * current data, and publishes atomically or records an actionable failure. Overlapping runs never publish twice.
 * Bounded to 50 per run; anything left is picked up a minute later. Failures here never affect other cron work.
 */
export async function runAnnouncementSchedule(limit = 50) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !publicEnv.supabaseUrl) return { published: 0, failed: 0, idle: true };
  try {
    const db = createClient<Database>(publicEnv.supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await db.rpc("run_due_announcements", { p_limit: limit });
    if (error) return { published: 0, failed: 0, idle: true };
    const result = data as { published?: number; failed?: number } | null;
    return { published: result?.published ?? 0, failed: result?.failed ?? 0, idle: false };
  } catch {
    return { published: 0, failed: 0, idle: true };
  }
}
