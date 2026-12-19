import {
  STUDENT_REACTIONS,
  type InboxFilter,
  type InboxItem,
  type LinkedClass,
  type NotificationKind,
  type ReactionCount,
  type StudentReaction,
} from "../../api/notifications.ts";
import type { IconName, StatusTone } from "../../design/index.ts";

export const CAIRO_TIME_ZONE = "Africa/Cairo";

export const REACTION_META: readonly Readonly<{ emoji: StudentReaction; label: string }>[] = [
  { emoji: "👍", label: "Thumbs up" },
  { emoji: "❤️", label: "Heart" },
  { emoji: "👏", label: "Clapping hands" },
  { emoji: "🔥", label: "Fire" },
  { emoji: "🙏", label: "Folded hands" },
  { emoji: "🎉", label: "Party popper" },
] as const;

export function reactionLabel(emoji: string): string {
  return REACTION_META.find((entry) => entry.emoji === emoji)?.label ?? emoji;
}

export function isStudentReaction(value: string): value is StudentReaction {
  return (STUDENT_REACTIONS as readonly string[]).includes(value);
}

export function filterLabel(filter: InboxFilter): string {
  switch (filter) {
    case "all":
      return "All";
    case "unread":
      return "Unread";
    case "notes":
      return "Notes";
  }
}

export function emptyCopy(filter: InboxFilter): Readonly<{ title: string; showReset: boolean }> {
  switch (filter) {
    case "unread":
      return { title: "You're all caught up", showReset: true };
    case "notes":
      return { title: "No notes yet", showReset: true };
    case "all":
      return { title: "No notifications yet", showReset: false };
  }
}

export function notificationIcon(kind: NotificationKind): Readonly<{ icon: IconName; tone: StatusTone }> {
  switch (kind) {
    case "announcement":
      return { icon: "megaphone-01", tone: "info" };
    case "academic_note":
      return { icon: "notebook", tone: "info" };
    case "result_published":
      return { icon: "trophy", tone: "success" };
    case "exam_opening":
    case "exam_closing":
      return { icon: "clock-01", tone: "warning" };
    case "lesson_published":
      return { icon: "book-open-01", tone: "info" };
    case "assignment_due":
      return { icon: "file-edit", tone: "warning" };
    case "class_reminder":
      return { icon: "calendar-clock", tone: "info" };
  }
}

export function safeItemPreview(item: Pick<InboxItem, "kind" | "preview">): string {
  if (item.kind === "result_published") return "Your result is ready.";
  return item.preview;
}

export function itemMetaLine(item: Pick<InboxItem, "kind" | "authorName" | "academyName" | "editedAt">): string {
  const parts: string[] = [];
  if ((item.kind === "announcement" || item.kind === "academic_note") && item.editedAt) parts.push("Updated");
  if (item.authorName) parts.push(item.authorName);
  parts.push(item.academyName);
  return parts.join(" · ");
}

export function authorInitials(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "E";
  return parts
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

function dayKeyInZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "0000";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

function shiftDayKey(dayKey: string, deltaDays: number): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  const year = String(utc.getUTCFullYear()).padStart(4, "0");
  const month = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const day = String(utc.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatClock(iso: string, hour12: boolean, timeZone = CAIRO_TIME_ZONE): string {
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: hour12 ? "numeric" : "2-digit",
    minute: "2-digit",
    ...(hour12 ? { hour12: true } : { hourCycle: "h23" }),
  })
    .format(instant)
    .replace(/[\u202f\u00a0]/g, " ");
}

export function formatDayHeading(dayKey: string, now: Date, timeZone = CAIRO_TIME_ZONE): string {
  const today = dayKeyInZone(now, timeZone);
  if (dayKey === today) return "Today";
  if (dayKey === shiftDayKey(today, -1)) return "Yesterday";
  const [y, m, d] = dayKey.split("-").map(Number);
  const sample = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1, 12, 0, 0));
  const sameYear = dayKey.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(sample);
}

/** Compact row timestamp: relative minutes/hours for today, clock time for older days. */
export function formatRowTime(iso: string, now: Date, hour12: boolean, timeZone = CAIRO_TIME_ZONE): string {
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) return "";
  const diffMs = now.getTime() - instant.getTime();
  if (dayKeyInZone(instant, timeZone) === dayKeyInZone(now, timeZone) && diffMs >= 0) {
    const minutes = Math.floor(diffMs / 60_000);
    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h`;
  }
  return formatClock(iso, hour12, timeZone);
}

/** Announcement header timestamp: e.g. "Today, 9:24 AM" or "13 December, 5:10 PM". */
export function formatAnnouncementTime(iso: string, now: Date, hour12: boolean, timeZone = CAIRO_TIME_ZONE): string {
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) return "";
  const day = formatDayHeading(dayKeyInZone(instant, timeZone), now, timeZone);
  return `${day}, ${formatClock(iso, hour12, timeZone)}`;
}

/** Linked class subtitle: e.g. "Today · 4:30–6:00 PM". */
export function formatLinkedClassTime(linked: LinkedClass, now: Date, hour12: boolean, timeZone = CAIRO_TIME_ZONE): string {
  const start = new Date(linked.startsAt);
  if (Number.isNaN(start.getTime())) return "";
  const day = formatDayHeading(dayKeyInZone(start, timeZone), now, timeZone);
  const from = formatClock(linked.startsAt, hour12, timeZone);
  if (!linked.endsAt) return `${day} · ${from}`;
  const to = formatClock(linked.endsAt, hour12, timeZone);
  if (hour12) {
    const fromSuffix = from.slice(-3);
    const toSuffix = to.slice(-3);
    if (fromSuffix === toSuffix && (fromSuffix === " AM" || fromSuffix === " PM")) {
      return `${day} · ${from.slice(0, -3)}–${to}`;
    }
  }
  return `${day} · ${from}–${to}`;
}

export type InboxSection = Readonly<{
  key: string;
  title: string;
  data: readonly InboxItem[];
}>;

/** Groups inbox items chronologically by Cairo calendar day ("Today", "Yesterday", "13 December"). */
export function groupInboxByDate(items: readonly InboxItem[], now: Date, timeZone = CAIRO_TIME_ZONE): InboxSection[] {
  const groups = new Map<string, InboxItem[]>();
  for (const item of items) {
    const instant = new Date(item.createdAt);
    const key = Number.isNaN(instant.getTime()) ? "unknown" : dayKeyInZone(instant, timeZone);
    const bucket = groups.get(key);
    if (bucket) bucket.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.entries()].map(([key, data]) => ({
    key,
    title: key === "unknown" ? "Earlier" : formatDayHeading(key, now, timeZone),
    data,
  }));
}

/** Pure optimistic reaction projection: replaces prior choice, removes zero-count groups. */
export function applyOptimisticReaction(
  current: readonly ReactionCount[],
  previousMine: string | null,
  nextMine: StudentReaction | null,
): readonly ReactionCount[] {
  if (previousMine === nextMine) return current;
  const counts = new Map<string, number>();
  for (const entry of current) {
    if (entry.count > 0) counts.set(entry.emoji, entry.count);
  }
  if (previousMine) {
    const decremented = (counts.get(previousMine) ?? 1) - 1;
    if (decremented > 0) counts.set(previousMine, decremented);
    else counts.delete(previousMine);
  }
  if (nextMine) {
    counts.set(nextMine, (counts.get(nextMine) ?? 0) + 1);
  }
  return [...counts.entries()].map(([emoji, count]) => ({ emoji, count }));
}
