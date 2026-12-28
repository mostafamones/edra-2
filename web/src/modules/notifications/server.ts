import "@tanstack/react-start/server-only";

import type { Db } from "@/lib/supabase/authority";
import { runNotificationDispatch as runBrowserPushDispatch } from "./dispatch.server";

/**
 * Public server API for other modules and the Worker entry: concern notification push to browsers and
 * staff app devices, run independently so one channel's failure never blocks the other.
 */
export async function runNotificationDispatch(): Promise<number> {
  const [browser, native] = await Promise.all([
    runBrowserPushDispatch().catch(() => 0),
    import("./staff-dispatch.server").then((staff) => staff.runStaffNotificationDispatch()).catch(() => 0),
  ]);
  return browser + native;
}

/** Global sign-out: the caller's browsers and staff app devices stop receiving push. Best effort; never blocks sign-out. */
export async function forgetPushSubscriptions(db: Pick<Db, "rpc">) {
  try { await db.rpc("forget_push_subscriptions"); } catch { /* Sign-out must still complete. */ }
}
