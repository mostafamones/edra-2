import { useEffect, useState } from "react";
import { academyNow } from "@/modules/schedules";
import { type CalendarEvent, minutes, monthGrid, shiftDay, shiftMonth, weekDays } from "./events";
import { clockLabel } from "./time";
import { useCalendarOptions } from "./use-options";
import type { CalendarView } from "./views";
import { useWeekStart } from "@/modules/account/browser";

type Kinds = ReadonlySet<CalendarEvent["kind"]>;

/** The calendar's client state: saved view options, the selected day, Cairo wall time and the shown range. */
export function useCalendar(userId: string | undefined, scope: string) {
  // 12-hour AM/PM unless the viewer opts into 24-hour here; the account time setting does not apply to the calendar.
  const { options, update } = useCalendarOptions(userId, scope);
  // Weeks start on the viewer's chosen day (Preferences); Sunday until it loads.
  const weekStart = useWeekStart().day;
  const view = options.view as CalendarView;
  const hidden: Kinds = new Set(options.hidden as CalendarEvent["kind"][]);
  const set = <K extends keyof typeof options>(key: K) => (value: (typeof options)[K]) => update(current => ({ ...current, [key]: value }));
  const setHidden = (change: Kinds | ((current: Kinds) => Kinds)) => update(current => ({
    ...current, hidden: [...(typeof change === "function" ? change(new Set(current.hidden as CalendarEvent["kind"][])) : change)],
  }));
  const timeFormat = options.hour24 ? "24h" as const : "12h" as const;
  const [wall, setWall] = useState(academyNow);
  const [selected, setSelected] = useState(() => academyNow().slice(0, 10));
  useEffect(() => { const timer = setInterval(() => setWall(academyNow()), 60_000); return () => clearInterval(timer); }, []);
  const today = wall.slice(0, 10), now = minutes(wall.slice(11)), days = weekDays(selected, weekStart), range = view === "month" ? monthGrid(selected, weekStart) : days;
  return {
    options, view, hidden, setHidden, timeFormat, today, now, selected, setSelected, range,
    setView: set("view"), setHour24: set("hour24"), setLevel: set("level"), setTrack: set("track"), setGroup: set("group"),
    clock: (value: number) => clockLabel(value, timeFormat),
    hourLabel: (hour: number) => options.hour24 ? `${String(hour % 24).padStart(2, "0")}:00` : `${hour % 12 || 12} ${hour % 24 < 12 ? "AM" : "PM"}`,
    step: (delta: number) => setSelected(day => view === "month" ? shiftMonth(day, delta) : shiftDay(day, delta * 7)),
    openDay: (day: string) => { setSelected(day); update(current => ({ ...current, view: "agenda" })); },
  };
}
