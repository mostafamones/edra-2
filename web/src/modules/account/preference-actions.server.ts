import "@tanstack/react-start/server-only";
import { cookieAuthority, type Authority } from "@/lib/supabase/authority";
import { WEEK_STARTS, type WeekStart } from "./week-start";
import type { DesktopAlerts } from "./desktop-alerts";

async function saveTimeFormatFor(authority: Authority, value: unknown) {
  if (value !== "12h" && value !== "24h") return { ok: false as const, message: "Choose a time format." };
  const { data, error } = await authority.db.from("profiles").update({ time_format: value }).eq("id", authority.userId).select("time_format").maybeSingle();
  if (error || !data) return { ok: false as const, message: "Couldn’t save your time format. Try again." };
  return { ok: true as const, userId: authority.userId, format: value };
}

export async function saveTimeFormat(value: unknown) {
  if (value !== "12h" && value !== "24h") return { ok: false as const, message: "Choose a time format." };
  const authority = await cookieAuthority();
  if (!authority) return { ok: false as const, message: "Sign in again to save your preference." };
  return saveTimeFormatFor(authority, value);
}

export async function saveWeekStart(value: unknown) {
  if (!WEEK_STARTS.includes(value as WeekStart)) return { ok: false as const, message: "Choose a first day." };
  const authority = await cookieAuthority();
  if (!authority) return { ok: false as const, message: "Sign in again to save your preference." };
  const { data, error } = await authority.db.from("profiles").update({ week_start: value as WeekStart }).eq("id", authority.userId).select("week_start").maybeSingle();
  if (error || !data) return { ok: false as const, message: "Couldn’t save your first day of the week. Try again." };
  return { ok: true as const, userId: authority.userId, value: value as WeekStart };
}

const ALERT_COLUMNS = { messages: "desktop_messages", mentions: "desktop_mentions", added: "desktop_added" } as const;

/** Turns one desktop alert on or off for the signed-in staff member, creating their preference row on first use. */
export async function saveDesktopAlert(value: unknown) {
  const input = value as { alert?: unknown; on?: unknown } | null;
  const alert = input?.alert as keyof DesktopAlerts;
  if (!input || !(alert in ALERT_COLUMNS) || typeof input.on !== "boolean") return { ok: false as const, message: "Choose an alert." };
  const authority = await cookieAuthority();
  if (!authority) return { ok: false as const, message: "Sign in again to save your preference." };
  const { data, error } = await authority.db.from("staff_preferences")
    .upsert({ user_id: authority.userId, updated_at: new Date().toISOString(), ...(alert === "messages" ? { desktop_messages: input.on } : alert === "mentions" ? { desktop_mentions: input.on } : { desktop_added: input.on }) }, { onConflict: "user_id" })
    .select("desktop_messages, desktop_mentions, desktop_added").maybeSingle();
  if (error || !data) return { ok: false as const, message: "Couldn’t save your notification choice. Try again." };
  return { ok: true as const, userId: authority.userId, alerts: { messages: data.desktop_messages, mentions: data.desktop_mentions, added: data.desktop_added } };
}
