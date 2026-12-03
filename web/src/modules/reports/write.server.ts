import "@tanstack/react-start/server-only";
import { cookieAuthority } from "@/lib/supabase/authority";

export async function writeAlertReport(data: { id: string; route: string; source: string }) {
  const authority = await cookieAuthority();
  if (!authority) return "unauthenticated";

  const { error } = await authority.db.rpc("record_alert_report", {
    p_id: data.id,
    p_route: data.route,
    p_source: data.source,
  });
  if (error?.message === "rate_limited") return "limit";
  if (error?.message === "unauthenticated") return "unauthenticated";
  return error ? "unavailable" : "saved";
}
