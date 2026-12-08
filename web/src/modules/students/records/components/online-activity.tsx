import Link from "@/components/shared/link";
import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { QueryContent } from "@/components/shared/query-content";
import { useSheetLink } from "@/components/shared/sheet-stack";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import { cn } from "@/lib/utils";
import { backlogHistory, inBacklog, timeline, type StudentActivity, type TimelineRow } from "../progress";

const DAY = 86_400_000;
const date = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short", year: "numeric" });
const month = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, month: "short" });
const day = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short" });
const ACCESS_LABELS = { locked: "Locked", expired: "Expired", revoked: "Revoked" } as const;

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
          <li className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-muted-foreground/25" aria-hidden="true" />
          {rows.map((row, index) => {
            const from = x(starts[index]);
            const to = row.opened !== null && row.finished !== null ? x(row.finished) : from;
            const text = describe(row);
            return (
              <li key={row.lessonId}>
                <Tooltip onOpenChange={open => setActive(open ? row.lessonId : current => current === row.lessonId ? null : current)}>
                  <TooltipTrigger asChild>
                    <button type="button" aria-label={text.join(". ")}
                      onPointerEnter={() => setActive(row.lessonId)} onPointerLeave={() => setActive(current => current === row.lessonId ? null : current)}
                      className={cn("absolute top-1/2 flex h-4 min-w-1 -translate-y-1/2 items-center border-x-2 border-chart-2 transition-opacity focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                        active && active !== row.lessonId && "opacity-20", active === row.lessonId && "z-10")}
                      style={{ left: `${from}%`, width: `${to - from}%` }}>
                      {to > from && <span className="h-1.5 w-full bg-chart-2" aria-hidden="true" />}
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

/** Online-only records: the unwatched backlog, its history where every date is known, and the lessons in it. */
export function StudentOnlineActivity({ query, base, onOpenProgress }: { query: UseQueryResult<StudentActivity, Error>; base: string; onOpenProgress: () => void }) {
  return (
    <Card id="student-online-activity" className="scroll-mt-24 gap-4 rounded-xl py-5" aria-labelledby="student-online-activity-title">
      <div className="flex items-center justify-between gap-4 px-5 sm:px-6">
        <h2 id="student-online-activity-title" className="text-sm text-muted-foreground">Online activity</h2>
        <Button size="sm" variant="outline" onClick={onOpenProgress}>
          Progress
          <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </div>
      <div className="px-5 sm:px-6">
        <QueryContent query={query} label="online activity" isEmpty={() => false} emptyTitle="No online activity">
          {data => <Backlog data={data} base={base} />}
        </QueryContent>
      </div>
    </Card>
  );
}

function Backlog({ data, base }: { data: StudentActivity; base: string }) {
  const [now] = useState(() => Date.now());
  const sheetLink = useSheetLink();
  const history = backlogHistory(data, now);
  const restricted = (["locked", "expired", "revoked"] as const).filter(status => data.backlog[status] > 0);
  const backlog = data.lessons.filter(inBacklog).sort((a, b) => (a.enteredAt ?? "").localeCompare(b.enteredAt ?? ""));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <p className="flex items-baseline gap-2">
          <span className="font-heading text-4xl leading-none font-semibold tabular-nums">{data.backlog.total}</span>
          <span className="text-sm text-muted-foreground">{data.backlog.total === 1 ? "unwatched lesson" : "unwatched lessons"}</span>
        </p>
        {(restricted.length > 0 || data.backlog.unavailable > 0) && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Backlog restrictions">
            {restricted.map(status => <li key={status}><Badge variant="secondary" className={status === "locked" ? "" : "text-destructive"}>{data.backlog[status]} {ACCESS_LABELS[status].toLowerCase()}</Badge></li>)}
            {data.backlog.unavailable > 0 && <li><Badge variant="outline">{data.backlog.unavailable} viewing unavailable</Badge></li>}
          </ul>
        )}
      </div>

      {history.exact && history.points.length > 0 && <BacklogLine points={history.points} />}
      {!history.exact && data.backlog.total > 0 && <p className="text-xs text-muted-foreground">Earlier backlog history is incomplete</p>}

      {backlog.length > 0 && (
        <ul className="divide-y" aria-label="Unwatched lessons">
          {backlog.slice(0, 5).map(lesson => (
            <li key={lesson.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <Link dir="auto" className="min-w-0 truncate rounded hover:underline focus-visible:ring-2 focus-visible:ring-ring" href={`${base}/content/${lesson.id}`} onClick={sheetLink({ kind: "lesson", lessonId: lesson.id })}>{lesson.title}</Link>
              <span className="flex shrink-0 items-center gap-1.5">
                {lesson.viewing.status === "partial" && <Badge variant="outline">Partly watched</Badge>}
                {lesson.access.status !== "active" && <Badge variant="secondary" className={lesson.access.status === "locked" ? "" : "text-destructive"}>{ACCESS_LABELS[lesson.access.status]}</Badge>}
              </span>
            </li>
          ))}
          {backlog.length > 5 && <li className="pt-2 text-xs text-muted-foreground tabular-nums">{backlog.length - 5} more in Progress</li>}
        </ul>
      )}
    </div>
  );
}

function BacklogLine({ points }: { points: { at: number; count: number }[] }) {
  const start = points[0].at;
  const range = Math.max(points[points.length - 1].at - start, DAY);
  const x = (at: number) => ((at - start) / range) * 100;
  const max = Math.max(1, ...points.map(point => point.count));
  const y = (count: number) => 36 - (count / max) * 32;
  const path = points.map((point, index) => `${index ? `H${x(point.at)}` : `M${x(point.at)} ${y(0)}`} V${y(point.count)}`).join(" ");
  const peak = points.reduce((best, point) => point.count > best.count ? point : best, points[0]);
  const last = points[points.length - 1];
  return (
    <figure className="space-y-1">
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-12 w-full overflow-visible" role="img"
        aria-label={`Backlog peaked at ${peak.count} on ${date.format(peak.at)} and is ${last.count} now`}>
        <path d={path} fill="none" className="stroke-muted-foreground" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="text-xs text-muted-foreground">Backlog over time</figcaption>
    </figure>
  );
}
