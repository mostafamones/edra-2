import "@tanstack/react-start/server-only";
import { cookieAuthority } from "@/lib/supabase/authority";
import { openErrorDetail } from "./detail.server";

export async function writeAlertReport(data: {
  id: string;
  route: string;
  source: string;
  message?: string;
  clientError?: string;
  sealedError?: string;
  online?: boolean;
}) {
  const authority = await cookieAuthority();
  if (!authority) return "unauthenticated";

  const { error } = await authority.db.rpc("record_alert_report", {
    p_id: data.id,
    p_route: data.route,
    p_source: data.source,
    p_message: data.message,
    p_client_error: data.clientError,
    // Only ciphertext this server sealed is stored as a server error; anything else is dropped.
    p_server_error: data.sealedError ? openErrorDetail(data.sealedError) ?? undefined : undefined,
    p_online: data.online,
  });
  if (error?.message === "rate_limited") return "limit";
  if (error?.message === "unauthenticated") return "unauthenticated";
  return error ? "unavailable" : "saved";
}
