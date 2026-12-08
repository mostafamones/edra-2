import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { QueryContent } from "@/components/shared/query-content";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import { cn } from "@/lib/utils";
import { timeline, type StudentActivity, type TimelineRow } from "../progress";

const DAY = 86_400_000;
const date = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short", year: "numeric" });
const month = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, month: "short" });
const day = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short" });

/** Online-only records: every lesson's open-to-finish period on one calendar-scaled line. Reads the whole record. */
export function StudentOnlineTimeline({ query }: { query: UseQueryResult<StudentActivity, Error> }) {
  return (
    <Card id="student-online-timeline" className="gap-4 rounded-xl py-5" aria-labelledby="student-online-timeline-title">
      <h2 id="student-online-timeline-title" className="px-5 text-sm text-muted-foreground sm:px-6">Viewing timeline</h2>
      <div className="px-5 sm:px-6">
        <QueryContent query={query} label="viewing timeline" isEmpty={data => !timeline(data).length} emptyTitle="No online viewing recorded">
          {data => <Timeline data={data} />}
        </QueryContent>
      </div>
    </Card>
  );
}

function Timeline({ data }: { data: StudentActivity }) {
  const [now] = useState(() => Date.now());
  const [active, setActive] = useState<string | null>(null);
  const rows = timeline(data);
  const starts = rows.map(row => row.opened ?? row.finished ?? row.earlierFinishes[0]);
  const start = Math.min(...starts, now - 14 * DAY);
  const x = (at: number) => ((at - start) / (now - start)) * 100;

  return (
    <TooltipProvider delayDuration={150}>
      <div className="space-y-1">
        <ul className="relative h-8" aria-label="Lesson viewing timeline">
          <li className="absolute inset-x-0 top-1/2 h-3 -translate-y-1/2 rounded-full bg-muted" aria-hidden="true" />
          {rows.map((row, index) => {
            const from = x(starts[index]);
            // An unfinished lesson stays open until access ends or today; an undated finish is only its open dot.
            const close = row.finished ?? (row.watched ? null : Math.min(now, ...[...row.expiries, ...row.revocations].filter(at => at >= starts[index])));
            const to = close === null ? from : Math.max(from, x(close));
            const text = describe(row);
            return (
              <li key={row.lessonId}>
                <Tooltip onOpenChange={open => setActive(open ? row.lessonId : current => current === row.lessonId ? null : current)}>
                  <TooltipTrigger asChild>
                    <button type="button" aria-label={text.join(". ")}
                      onPointerEnter={() => setActive(row.lessonId)} onPointerLeave={() => setActive(current => current === row.lessonId ? null : current)}
                      className={cn("absolute top-1/2 h-3 -translate-y-1/2 rounded-full transition-opacity focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        row.finished === null ? "bg-chart-2/40" : "bg-chart-2",
                        active && active !== row.lessonId && "opacity-20", active === row.lessonId && "z-10")}
                      style={{ left: `${from}%`, width: `${to - from}%` }}>
                      <Dot at="0%" />
                      {row.finished !== null && to > from && <Dot at="100%" />}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-64 space-y-0.5 text-left">
                    <p dir="auto" className="font-medium">{row.title}</p>
                    {text.slice(1).map(line => <p key={line}>{line}</p>)}
                  </TooltipContent>
                </Tooltip>
              </li>
            );
          })}
        </ul>
        <Axis start={start} end={now} x={x} />
      </div>
    </TooltipProvider>
  );
}

/** A dated moment on a segment: the first open or the finish. */
function Dot({ at }: { at: string }) {
  return <span className="absolute top-1/2 size-4 -translate-1/2 rounded-full border-2 border-chart-2 bg-background" style={{ left: at }} aria-hidden="true" />;
}

/** The tooltip and accessible label: title first, then dated facts. */
function describe(row: TimelineRow) {
  const lines = [row.title];
  if (row.opened !== null) lines.push(`Opened ${date.format(row.opened)}`);
  if (row.finished !== null) {
    const days = row.opened !== null ? Math.round((row.finished - row.opened) / DAY) : null;
    lines.push(`Watched ${date.format(row.finished)}${days === null ? "" : days === 0 ? " · same day" : ` · ${days} ${days === 1 ? "day" : "days"}`}`);
  } else lines.push(row.watched ? "Watched · date not recorded" : "Not finished");
  for (const at of row.earlierFinishes) lines.push(`Earlier material watched ${date.format(at)}`);
  for (const at of row.expiries) lines.push(`Access expired ${date.format(at)}`);
  for (const at of row.revocations) lines.push(`Access revoked ${date.format(at)}`);
  return lines;
}

function Axis({ start, end, x }: { start: number; end: number; x: (at: number) => number }) {
  const ticks: { at: number; label: string }[] = [];
  const first = new Date(start);
  for (let cursor = Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1); cursor < end; cursor = Date.UTC(new Date(cursor).getUTCFullYear(), new Date(cursor).getUTCMonth() + 1, 1))
    ticks.push({ at: cursor, label: month.format(cursor) });
  // Short ranges get weekly ticks instead of a lone month label.
  if (ticks.length < 2) { ticks.length = 0; for (let cursor = start + 7 * DAY; cursor < end; cursor += 7 * DAY) ticks.push({ at: cursor, label: day.format(cursor) }); }
  return (
    <div className="relative h-4 overflow-hidden text-[11px] text-muted-foreground" aria-hidden="true">
      {ticks.map(tick => <span key={tick.at} className="absolute top-0 -translate-x-1/2 whitespace-nowrap" style={{ left: `${x(tick.at)}%` }}>{tick.label}</span>)}
    </div>
  );
}
