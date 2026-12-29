import { useQuery } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/modules/auth";
import { parseTimeFormat } from "./time-format";
import { parseDesktopAlerts } from "./desktop-alerts";
import { parseWeekStart, weekStartDay } from "./week-start";

export const timeFormatKey = (userId: string) => ["account", "time-format", userId] as const;
export function useTimeFormat() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: timeFormatKey(user?.id ?? "none"), enabled: !!user,
    queryFn: async ({ signal }) => {
      const { data, error } = await createClient().from("profiles").select("time_format").eq("id", user!.id).abortSignal(signal).single();
      if (error) throw new Error(error.message);
      return parseTimeFormat(data.time_format);
    },
  });
  return { ...query, format: query.data ?? "24h", userId: user?.id };
}

export const weekStartKey = (userId: string) => ["account", "week-start", userId] as const;
/** The viewer's first day of the week; Sunday until it loads or for a signed-out viewer. */
export function useWeekStart() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: weekStartKey(user?.id ?? "none"), enabled: !!user, staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await createClient().from("profiles").select("week_start").eq("id", user!.id).abortSignal(signal).single();
      if (error) throw new Error(error.message);
      return parseWeekStart(data.week_start);
    },
  });
  const value = query.data ?? "sunday";
  return { ...query, value, day: weekStartDay(value), userId: user?.id };
}

export const desktopAlertsKey = (userId: string) => ["account", "desktop-alerts", userId] as const;
/** Desktop notification choices (staff only); a missing preference row means every alert is on. */
export function useDesktopAlerts(enabled = true) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: desktopAlertsKey(user?.id ?? "none"), enabled: enabled && !!user,
    queryFn: async ({ signal }) => {
      const { data, error } = await createClient().from("staff_preferences").select("desktop_messages, desktop_mentions, desktop_added").eq("user_id", user!.id).abortSignal(signal).maybeSingle();
      if (error) throw new Error(error.message);
      return parseDesktopAlerts(data);
    },
  });
  return { ...query, userId: user?.id };
}
