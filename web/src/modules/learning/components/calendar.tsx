import { useEffect, useRef, useState } from "react";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { usePathname, useRouter, useSearchParams } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { formatClock, useTimeFormat, type TimeFormat } from "@/modules/account";
import { dateLabel, layoutEvents, shiftDay } from "@/modules/calendar/events";

import type { StudentEvent } from "../calendar";
import type { LearningCalendarData } from "../server";
import { AcademyFilter } from "./academy-filter";

const HOUR = 56;
const KIND = { class: "Class", assignment: "Due", exam: "Exam" } as const;

/** A weekly grid on desktop and a daily agenda on phones, in Cairo dates and the account's time format. Key it by week. */
export function LearningCalendar({ data: { scope, days, today, academies, events, failures } }: { data: LearningCalendarData }) {
  const { format } = useTimeFormat();
  const router = useRouter();
  const params = useSearchParams();
  const pathname = usePathname();
  const [selected, setSelected] = useState(days.includes(today) ? today : days[0]);
  const [retrying, setRetrying] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  // Morning first; the student scrolls freely afterwards. The page is keyed by week, so this runs once per week.
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = 7 * HOUR; }, []);
  // Week links keep the academy filter, so Back returns to the same view.
  const weekHref = (day: string | null) => {
    const next = new URLSearchParams(params);
    if (day) next.set("week", day); else next.delete("week");
    return next.size ? `${pathname}?${next}` : pathname;
  };
  const mixed = !scope && academies.length > 1;
  const retry = async () => { setRetrying(true); try { await router.refresh(); } finally { setRetrying(false); } };
  const timed = events.filter((event) => !event.allDay);
  const nothing = events.length === 0;

  return (
    <main className="page-shell">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Calendar</h1>
        <AcademyFilter academies={academies} value={scope?.slug} query={Object.fromEntries([...params].filter(([key]) => key === "week"))} />
      </div>
      <div className="flex items-center gap-1 self-start rounded-lg bg-card p-1">
        <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" asChild><Link href={weekHref(shiftDay(days[0], -7))} aria-label="Previous week"><HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} aria-hidden="true" /></Link></Button></TooltipTrigger><TooltipContent>Previous week</TooltipContent></Tooltip>
        <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="sm" asChild><Link href={weekHref(null)}>{dateLabel(days[0], { day: "numeric", month: "short" })} – {dateLabel(days[6], { day: "numeric", month: "short", year: "numeric" })}</Link></Button></TooltipTrigger><TooltipContent>This week</TooltipContent></Tooltip>
        <Tooltip><TooltipTrigger asChild><Button variant="ghost" size="icon-sm" asChild><Link href={weekHref(shiftDay(days[0], 7))} aria-label="Next week"><HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} aria-hidden="true" /></Link></Button></TooltipTrigger><TooltipContent>Next week</TooltipContent></Tooltip>
      </div>
      {failures.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 p-4 text-sm">
          <span className="flex-1">Couldn’t load {failures.join(", ")}.</span>
          <Button size="sm" variant="outline" disabled={retrying} onClick={() => void retry()}>Retry</Button>
        </div>
      )}

      <div className="flex flex-col gap-4 md:hidden">
        <div className="grid grid-cols-7 gap-1" role="group" aria-label="Choose a day">
          {days.map((day) => (
            <Button key={day} variant={selected === day ? "default" : "ghost"} className="h-auto flex-col gap-1 px-1 py-2" aria-pressed={selected === day} onClick={() => setSelected(day)}>
              <span className="text-xs">{dateLabel(day, { weekday: "narrow" })}</span>
              <span className={cn("tabular-nums", day === today && selected !== day && "text-primary")}>{Number(day.slice(-2))}</span>
            </Button>
          ))}
        </div>
        <h2 className="font-medium">{dateLabel(selected, { weekday: "long", day: "numeric", month: "long" })}</h2>
        {events.some((event) => event.day === selected)
          ? <ul className="flex flex-col gap-2">{events.filter((event) => event.day === selected).map((event) => <li key={event.id}><EventCard event={event} format={format} mixed={mixed} /></li>)}</ul>
          : <Empty className="rounded-xl border border-dashed py-10"><EmptyHeader><EmptyTitle>No events</EmptyTitle></EmptyHeader></Empty>}
      </div>

      {nothing ? (
        <Empty className="hidden rounded-xl border border-dashed py-16 md:flex"><EmptyHeader><EmptyTitle>No events this week</EmptyTitle></EmptyHeader></Empty>
      ) : (
        <div ref={scroller} className="hidden max-h-[calc(100svh-14rem)] min-h-96 overflow-y-auto rounded-xl border bg-card/30 md:block">
          <div className="sticky top-0 z-20 grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-b bg-background">
            <div />
            {days.map((day) => (
              <div key={day} className={cn("flex flex-col items-center gap-0.5 border-l px-1 py-2", day === today && "bg-primary/5")}>
                <span className={cn("text-xs font-medium uppercase tracking-wide", day === today ? "text-primary" : "text-muted-foreground")}>{dateLabel(day, { weekday: "short" })}</span>
                <span className={cn("flex size-7 items-center justify-center rounded-full text-sm font-semibold tabular-nums", day === today && "bg-primary text-primary-foreground")}>{Number(day.slice(-2))}</span>
              </div>
            ))}
            <div />
            {days.map((day) => (
              <div key={day} className="flex min-w-0 flex-col gap-1 border-l border-t p-1">
                {events.filter((event) => event.allDay && event.day === day).map((event) => <EventCard key={event.id} event={event} format={format} mixed={mixed} compact />)}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]">
            <div className="relative" style={{ height: 24 * HOUR }}>
              {Array.from({ length: 24 }, (_, hour) => <span key={hour} className="absolute left-2 text-[11px] tabular-nums text-muted-foreground" style={{ top: hour * HOUR + 2 }}>{formatClock(hour * 60, format)}</span>)}
            </div>
            {days.map((day) => (
              <div key={day} className={cn("relative border-l", day === today && "bg-primary/5")} style={{ height: 24 * HOUR }}>
                {Array.from({ length: 24 }, (_, hour) => <div key={hour} className="absolute inset-x-0 border-t border-border/50" style={{ top: hour * HOUR }} />)}
                {layoutEvents(timed.filter((event) => event.day === day)).map(({ event, lane, lanes }) => (
                  <div key={event.id} className="absolute z-10 px-0.5" style={{ top: event.start / 60 * HOUR + 1, height: Math.max(26, (event.end - event.start) / 60 * HOUR - 2), left: `${lane / lanes * 100}%`, width: `${100 / lanes}%` }}>
                    <EventCard event={event} format={format} mixed={mixed} compact fill />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}

function timeText(event: StudentEvent, format: TimeFormat) {
  if (event.kind === "assignment") return `Due ${formatClock(event.start, format)}`;
  if (event.kind === "exam" && !event.closesAt) return `Opens ${formatClock(event.start, format)}`;
  return `${formatClock(event.start, format)} – ${formatClock(event.end, format)}`;
}

/** An event; assessment events open their existing detail page, which starts nothing by itself. */
function EventCard({ event, format, mixed, compact = false, fill = false }: { event: StudentEvent; format: TimeFormat; mixed: boolean; compact?: boolean; fill?: boolean }) {
  const tone = event.kind === "class" ? "border-l-primary" : event.kind === "exam" ? "border-l-destructive" : "border-l-muted-foreground";
  const body = (
    <>
      <span className={cn("truncate font-medium", compact ? "text-xs" : "text-sm")}>{event.title}</span>
      <span className={cn("flex flex-wrap gap-x-2 text-muted-foreground", compact ? "text-[11px]" : "text-xs")}>
        {!compact && <span>{KIND[event.kind]}</span>}
        <span className="tabular-nums">{timeText(event, format)}</span>
        {!compact && event.location && <span>{event.location}</span>}
        {mixed && <span className="truncate">{event.academy.name}</span>}
      </span>
      {event.live && <Badge className="self-start">Live</Badge>}
    </>
  );
  const className = cn("flex min-w-0 flex-col gap-0.5 overflow-hidden rounded-md border border-l-4 bg-card px-2 py-1 text-left", tone, fill && "h-full", !compact && "px-3 py-2");
  return event.href
    ? <Link href={event.href} className={cn(className, "outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring")}>{body}</Link>
    : <div className={className}>{body}</div>;
}
