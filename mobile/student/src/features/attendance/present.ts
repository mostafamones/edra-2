import type { AttendanceRow, AttendanceStatus } from "../../api/attendance.ts";

export const MARKS = {
  present: { label: "Present", icon: "tick-02", tone: "success" },
  late: { label: "Late", icon: "clock-01", tone: "warning" },
  absent: { label: "Absent", icon: "cancel-01", tone: "danger" },
  excused: { label: "Excused", icon: "checkmark-circle-02", tone: "info" },
} as const;

const academyTime = { timeZone: "Africa/Cairo" };
const day = new Intl.DateTimeFormat("en-GB", { ...academyTime, day: "numeric" });
const month = new Intl.DateTimeFormat("en-GB", { ...academyTime, month: "short" });
const date = new Intl.DateTimeFormat("en-GB", { ...academyTime, day: "numeric", month: "short" });
const longDate = new Intl.DateTimeFormat("en-GB", { ...academyTime, weekday: "short", day: "numeric", month: "short" });
const clock12 = new Intl.DateTimeFormat("en-US", { ...academyTime, hour: "numeric", minute: "2-digit", hour12: true });
const clock24 = new Intl.DateTimeFormat("en-US", { ...academyTime, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function classDate(iso: string, hour12 = true) {
  const instant = new Date(iso);
  return {
    day: day.format(instant),
    month: month.format(instant),
    date: date.format(instant),
    longDate: longDate.format(instant).replace(",", ""),
    time: (hour12 ? clock12 : clock24).format(instant).replace(/[\u202f\u00a0]/g, " "),
  };
}

export function classHistory(items: readonly AttendanceRow[], status: AttendanceStatus | null) {
  return items.filter((item) => status === null || item.status === status);
}

export function chronological(items: readonly AttendanceRow[]) {
  return items.slice().sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.sessionId.localeCompare(b.sessionId));
}
