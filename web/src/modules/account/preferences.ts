import { useQuery } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/modules/auth";
import { parseTimeFormat } from "./time-format";
import { parseDesktopAlerts } from "./desktop-alerts";
import { parseWeekStart, weekStartDay } from "./week-start";

export const profilePreferencesKey = (userId: string) => ["account", "profile-preferences", userId] as const;
/** Shared profiles preference read (`time_format` + `week_start`) so pages mounting both hooks issue one query. */
function useProfilePreferences() {
  const { user } = useAuth();
  return {
    userId: user?.id,
    query: useQuery({
      queryKey: profilePreferencesKey(user?.id ?? "none"),
      enabled: !!user,
      staleTime: 5 * 60_000,
      queryFn: async ({ signal }) => {
        const { data, error } = await createClient()
          .from("profiles")
          .select("time_format, week_start")
          .eq("id", user!.id)
          .abortSignal(signal)
          .single();
        if (error) throw new Error(error.message);
        return {
          timeFormat: parseTimeFormat(data.time_format),
          weekStart: parseWeekStart(data.week_start),
        };
      },
    }),
  };
}

export const timeFormatKey = (userId: string) => profilePreferencesKey(userId);
export function useTimeFormat() {
  const { userId, query } = useProfilePreferences();
  return { ...query, data: query.data?.timeFormat, format: query.data?.timeFormat ?? "24h", userId };
}

export const weekStartKey = (userId: string) => profilePreferencesKey(userId);
/** The viewer's first day of the week; Sunday until it loads or for a signed-out viewer. */
export function useWeekStart() {
  const { userId, query } = useProfilePreferences();
  const value = query.data?.weekStart ?? "sunday";
  return { ...query, data: query.data?.weekStart, value, day: weekStartDay(value), userId };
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
