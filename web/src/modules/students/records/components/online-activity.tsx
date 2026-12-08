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
import { backlogHistory, inBacklog, timeline, type StudentActivity, type TimelineMark } from "../progress";

const DAY = 86_400_000;
const LANE = 20;
const date = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short", year: "numeric" });
const month = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, month: "short" });
const day = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short" });
const MARK_LABELS: Record<TimelineMark["kind"], string> = { opened: "Opened explanation", watched: "Watched explanations", expired: "Access expired", revoked: "Access revoked" };
const MARK_STYLES: Record<TimelineMark["kind"], string> = {
  opened: "border-2 border-chart-2 bg-card",
  watched: "bg-chart-2",
  expired: "bg-muted-foreground",
  revoked: "bg-destructive",
};
const ACCESS_LABELS = { locked: "Locked", expired: "Expired", revoked: "Revoked" } as const;

/** Online-only records: a calendar-scaled playback timeline and the unwatched backlog. Reads the whole record, not a Progress page. */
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
          {data => <Activity data={data} base={base} />}
        </QueryContent>
      </div>
    </Card>
  );
}

function Activity({ data, base }: { data: StudentActivity; base: string }) {
  const [now] = useState(() => Date.now());
  const sheetLink = useSheetLink();
  const history = backlogHistory(data, now);
  const firstMark = Math.min(...data.lessons.flatMap(lesson => [lesson.viewing.firstOpenedAt, ...lesson.viewing.finishes.map(finish => finish.at), ...lesson.expiries, ...lesson.revocations])
    .filter((value): value is string => Boolean(value)).map(value => Date.parse(value)));
  const start = Math.min(firstMark, history.exact && history.points.length ? history.points[0].at : Infinity, now - 14 * DAY);
  const range = now - start;
  const { rows, lanes } = timeline(data, range * 0.03);
  const x = (at: number) => ((at - start) / range) * 100;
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

      {rows.length > 0 || history.exact && history.points.length > 0 ? (
        <TooltipProvider delayDuration={300}>
          <div className="space-y-2">
            <Axis start={start} end={now} x={x} />
            {rows.length > 0 && (
              <div className="max-h-64 overflow-y-auto overflow-x-hidden">
                <ul className="relative" style={{ height: lanes * LANE }} aria-label="Lesson playback timeline">
                  {rows.map(row => (
                    <li key={row.lessonId} className="absolute inset-x-0" style={{ top: row.lane * LANE, height: LANE }}>
                      <span className="absolute inset-x-0 top-1/2 h-px bg-muted-foreground/20" aria-hidden="true" />
                      {row.span && <span className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-chart-2/50" style={{ left: `${x(row.span.from)}%`, width: `${Math.max(x(row.span.to) - x(row.span.from), 0.5)}%` }} aria-hidden="true" />}
                      {row.marks.map((mark, index) => {
                        const elapsed = mark.kind === "watched" && mark.current && row.span ? Math.round((row.span.to - row.span.from) / DAY) : null;
                        const text = `${row.title}: ${MARK_LABELS[mark.kind]}${mark.kind === "watched" && !mark.current ? " (earlier material)" : ""}, ${date.format(mark.at)}${elapsed !== null ? `, ${elapsed === 0 ? "same day as opening" : `${elapsed} ${elapsed === 1 ? "day" : "days"} after opening`}` : ""}`;
                        return (
                          <Tooltip key={`${mark.kind}:${mark.at}:${index}`}>
                            <TooltipTrigger asChild>
                              <button type="button" aria-label={text} className="absolute top-1/2 flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" style={{ left: `${x(mark.at)}%` }}>
                                <span className={cn("size-2.5 rounded-full", MARK_STYLES[mark.kind])} aria-hidden="true" />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>{text}</TooltipContent>
                          </Tooltip>
                        );
                      })}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {history.exact && history.points.length > 0 && <BacklogLine points={history.points} x={x} />}
            <ul className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs text-muted-foreground" aria-label="Legend">
              {(Object.keys(MARK_LABELS) as TimelineMark["kind"][]).map(kind => (
                <li key={kind} className="flex items-center gap-1.5"><span className={cn("size-2.5 rounded-full", MARK_STYLES[kind])} aria-hidden="true" />{MARK_LABELS[kind]}</li>
              ))}
            </ul>
          </div>
        </TooltipProvider>
      ) : (
        <p className="text-sm text-muted-foreground">No online activity recorded</p>
      )}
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

function Axis({ start, end, x }: { start: number; end: number; x: (at: number) => number }) {
  const ticks: { at: number; label: string }[] = [];
  const first = new Date(start);
  for (let cursor = Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1); cursor < end; cursor = Date.UTC(new Date(cursor).getUTCFullYear(), new Date(cursor).getUTCMonth() + 1, 1))
    ticks.push({ at: cursor, label: month.format(cursor) });
  // Short ranges get weekly ticks instead of a lone month label.
  if (ticks.length < 2) { ticks.length = 0; for (let cursor = start + 7 * DAY; cursor < end; cursor += 7 * DAY) ticks.push({ at: cursor, label: day.format(cursor) }); }
  return (
    <div className="relative h-5 border-b border-muted-foreground/30 text-[11px] text-muted-foreground" aria-hidden="true">
      {ticks.map(tick => <span key={tick.at} className="absolute bottom-0 -translate-x-1/2 border-l border-muted-foreground/30 pb-1 pl-0.5 whitespace-nowrap" style={{ left: `${x(tick.at)}%` }}>{tick.label}</span>)}
    </div>
  );
}

function BacklogLine({ points, x }: { points: { at: number; count: number }[]; x: (at: number) => number }) {
  const max = Math.max(1, ...points.map(point => point.count));
  const y = (count: number) => 36 - (count / max) * 32;
  const path = points.map((point, index) => `${index ? `H${x(point.at)}` : `M${x(point.at)} ${y(0)} V${y(point.count)}`} V${y(point.count)}`).join(" ");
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
