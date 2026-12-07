import type { ComponentProps } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Clock01Icon } from "@hugeicons/core-free-icons";
import Link from "@/components/shared/link";
import type { TimeFormat } from "@/modules/account";
import { clockLabel } from "./time";
import type { CalendarEvent } from "./events";

export const ACCENTS = { session: "bg-primary", assignment: "bg-amber-500", exam: "bg-rose-500" } as const;
const TONES = {
  session: "border-l-primary bg-primary/10 text-foreground",
  assignment: "border-l-amber-500 bg-amber-500/15 text-foreground",
  exam: "border-l-rose-500 bg-rose-500/15 text-foreground",
} as const;

export type FaceEvent = Pick<CalendarEvent, "title" | "kind" | "day" | "start" | "end" | "deadline" | "window" | "openOnly" | "live" | "recorded">;
export type FaceVariant = "tile" | "chip" | "row";

/** Anything already behind the current time reads as history; a live session never does. */
export const isPast = (event: FaceEvent, today: string, now: number) =>
  !event.live && (event.day < today || (event.day === today && (event.deadline ? event.start : event.end) <= now));

/**
 * How one event looks in a calendar: a time-grid tile, a month chip or an agenda row.
 * Renders a link with `href`, otherwise a button that a popover trigger can wrap.
 */
export function EventFace({ event, variant, compact = false, past, format, meta, href, className = "", ...props }: ComponentProps<"button"> & {
  event: FaceEvent; variant: FaceVariant; compact?: boolean; past: boolean; format: TimeFormat;
  /** Secondary line: the row's subtitle and the tile's fallback text. */
  meta?: string | null; href?: string | null;
}) {
  const clock = (value: number) => clockLabel(value, format);
  const time = event.deadline ? `Due ${clock(event.start)}` : event.openOnly ? `Opens ${clock(event.start)}` : `${clock(event.start)}–${clock(event.end)}`;
  const muted = past ? "opacity-60" : "";
  const label = `${event.title}, ${event.window ? "assessment window" : time}${event.live ? ", live" : ""}`;
  const look = variant === "row"
    ? `grid w-full min-w-0 grid-cols-[6.5rem_auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-3 py-2.5 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring ${muted}`
    : variant === "chip"
      ? `flex w-full min-w-0 items-center gap-1.5 rounded px-1.5 py-0.5 text-left text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring ${event.live ? "bg-primary/10" : ""} ${muted}`
      : `relative flex h-full w-full min-w-0 flex-col gap-0.5 overflow-hidden rounded-md border-l-[3px] px-2 py-1.5 text-left text-xs leading-snug outline-none transition-[filter,box-shadow] hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring dark:hover:brightness-125 ${TONES[event.kind]} ${event.live ? "ring-2 ring-primary" : ""} ${muted}`;
  const body = variant === "row" ? <>
    <span className="text-sm tabular-nums text-muted-foreground">{event.window ? "Window" : event.deadline ? `Due ${clock(event.start)}` : event.openOnly ? `Opens ${clock(event.start)}` : <>{clock(event.start)}<span className="block text-xs">{clock(event.end)}</span></>}</span>
    <span aria-hidden="true" className={`h-9 w-1 rounded-full ${ACCENTS[event.kind]}`} />
    <span className="min-w-0"><span className="block truncate text-sm font-medium text-foreground">{event.title}</span><span className="block truncate text-xs text-muted-foreground">{meta}</span></span>
    {event.live ? <span className="flex items-center gap-1.5 text-xs font-medium text-primary"><span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-primary" />Live</span> : event.recorded ? <span className="text-xs">Recorded</span> : <span />}
  </> : variant === "chip" ? <>
    <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${ACCENTS[event.kind]}`} />
    {!event.deadline && !event.window && <span className="shrink-0 tabular-nums text-muted-foreground">{clock(event.start)}</span>}
    <span className="truncate font-medium">{event.title}</span>
  </> : <>
    {!event.deadline && <span className="flex items-center gap-1 tabular-nums opacity-75">{event.live && <span aria-hidden="true" className="size-1.5 shrink-0 animate-pulse rounded-full bg-primary" />}{event.window ? `${event.kind} window` : event.live ? `${clock(event.start)} · Live` : time}</span>}
    <span className={`min-w-0 text-[13px] font-semibold ${compact ? "line-clamp-2" : "line-clamp-3"}`}>{event.title}</span>
    {event.deadline ? <span className="flex items-center gap-1 tabular-nums opacity-75"><HugeiconsIcon icon={Clock01Icon} strokeWidth={1.5} className="size-3 shrink-0" />Due {clock(event.start)}</span> : !compact && meta && <span className="truncate opacity-75">{meta}</span>}
  </>;
  return href
    ? <Link href={href} aria-label={label} className={`${look} ${className}`}>{body}</Link>
    : <button type="button" aria-label={label} {...props} className={`${look} ${className}`}>{body}</button>;
}
