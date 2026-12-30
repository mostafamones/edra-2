import type { UseQueryResult } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Segmented } from "@/components/shared/segmented";
import { QueryContent } from "@/components/shared/query-content";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import { cn } from "@/lib/utils";
import { timeline, type StudentActivity, type TimelineRow } from "../progress";

const DAY = 86_400_000;
const date = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short", year: "numeric" });
const day = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short" });

/** Online-only records: every lesson's open-to-finish period on one calendar-scaled line. Reads the whole record. */
export function StudentOnlineTimeline({ query }: { query: UseQueryResult<StudentActivity, Error> }) {
  const [range, setRange] = useState<"30" | "90">("30");
  return (
    <Card id="student-online-timeline" className="gap-4 rounded-xl py-5" aria-labelledby="student-online-timeline-title">
      <div className="flex items-center justify-between gap-3 px-5 sm:px-6">
        <h2 id="student-online-timeline-title" className="text-sm text-muted-foreground">Online Timeline</h2>
        <Segmented label="Timeline range" value={range} onChange={setRange}
          options={[{ value: "30" as const, label: "30 days" }, { value: "90" as const, label: "90 days" }]} />
      </div>
      <div className="px-5 sm:px-6">
        <QueryContent query={query} label="viewing timeline" isEmpty={data => !timeline(data).length} emptyTitle="No online viewing recorded">
          {data => <Timeline data={data} days={Number(range)} />}
        </QueryContent>
      </div>
    </Card>
  );
}

type Span = { row: TimelineRow; from: number; to: number; end: number | null; state: "completed" | "expired" | "revoked" | "open" };

/** Where a lesson's period ends: its dated finish, the access that ended it, or today while it is still open. */
function span(row: TimelineRow, from: number, now: number): Span {
  if (row.finished !== null || row.watched) return { row, from, to: row.finished ?? from, end: row.finished, state: "completed" };
  const ends = [...row.expiries.map(at => ({ at, state: "expired" as const })), ...row.revocations.map(at => ({ at, state: "revoked" as const }))]
    .filter(item => item.at >= Math.max(from, ...row.extensions)).sort((a, b) => a.at - b.at);
  return ends[0] && ends[0].at <= now ? { row, from, to: ends[0].at, end: ends[0].at, state: ends[0].state } : { row, from, to: now, end: null, state: "open" };
}

const FILL: Record<Span["state"], string> = {
  completed: "bg-chart-4",
  expired: "bg-linear-to-r from-chart-4 from-55% to-amber-500",
  revoked: "bg-linear-to-r from-chart-4 from-55% to-amber-500",
  open: "bg-linear-to-r from-chart-4 from-55% to-chart-4/30",
};

const TRACK_PAD = 2;
const LANE_HEIGHT = 10;
const LANE_GAP = 3;
const MAX_LANES = 3;
const MIN_PILL_PX = 24;
const VISUAL_GAP_PX = 2;

/**
 * Packs visible spans into overlap clusters (at most 3 lanes per cluster) and centers smaller
 * clusters vertically inside the track so non-overlapping pills sit on the middle row when 3 rows exist.
 */
function packLanes(spans: Span[], start: number, end: number, trackWidth: number) {
  const minMs = (MIN_PILL_PX / trackWidth) * (end - start);
  const gapMs = (VISUAL_GAP_PX / trackWidth) * (end - start);
  const clusters: Array<{ placed: Array<{ id: string; lane: number }>; lanes: number }> = [];
  let cluster: Span[] = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    if (!cluster.length) return;
    const laneEnds: number[] = [];
    const placed = cluster.map(item => {
      let lane = laneEnds.findIndex(laneEnd => laneEnd + gapMs <= item.from);
      if (lane === -1) {
        if (laneEnds.length < MAX_LANES) {
          lane = laneEnds.length;
          laneEnds.push(0);
        } else {
          lane = laneEnds.reduce((best, endAt, index) => (endAt < laneEnds[best] ? index : best), 0);
        }
      }
      laneEnds[lane] = Math.max(laneEnds[lane], item.to, item.from + minMs);
      return { id: item.row.lessonId, lane };
    });
    clusters.push({ placed, lanes: laneEnds.length });
    cluster = [];
    clusterEnd = -Infinity;
  };

  for (const item of spans) {
    if (item.to < start || item.from > end) continue;
    if (cluster.length && clusterEnd + gapMs <= item.from) flush();
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.to, item.from + minMs);
  }
  flush();

  const laneCount = Math.max(1, ...clusters.map(item => item.lanes));
  const innerHeight = laneCount * LANE_HEIGHT + (laneCount - 1) * LANE_GAP;
  const tops = new Map<string, number>();
  for (const group of clusters) {
    const groupHeight = group.lanes * LANE_HEIGHT + (group.lanes - 1) * LANE_GAP;
    const offset = (innerHeight - groupHeight) / 2;
    for (const { id, lane } of group.placed) tops.set(id, offset + lane * (LANE_HEIGHT + LANE_GAP));
  }
  return { tops, laneCount, defaultTop: (innerHeight - LANE_HEIGHT) / 2 };
}

function Timeline({ data, days }: { data: StudentActivity; days: number }) {
  const [now] = useState(() => Date.now());
  const [active, setActive] = useState<string | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [trackWidth, setTrackWidth] = useState(800);

  useEffect(() => {
    const element = trackRef.current;
    if (!element) return;
    const commit = (width: number) => { if (width > 0) setTrackWidth((current) => (current === width ? current : width)); };
    commit(element.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      commit(entry ? Math.round(entry.contentRect.width) : element.clientWidth);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const start = now - days * DAY;
  // Every period stays mounted and only the scale changes, so switching ranges slides them like a zoom; the track clips what falls outside.
  const spans = timeline(data).map(row => span(row, row.opened ?? row.finished ?? row.earlierFinishes[0], now));
  const { tops, laneCount, defaultTop } = packLanes(spans, start, now, trackWidth);
  const trackHeight = TRACK_PAD * 2 + laneCount * LANE_HEIGHT + (laneCount - 1) * LANE_GAP;
  const x = (at: number) => ((at - start) / (now - start)) * 100;
  const leave = (id: string) => setActive(current => current === id ? null : current);

  return (
    <div className="space-y-1.5">
      <div ref={trackRef} className="relative overflow-hidden rounded-[7px] bg-muted transition-[height] duration-500 ease-out" style={{ height: `${trackHeight}px` }}>
        {/* Overlapping visible periods stack into up to 3 lanes; hovering one lifts it and mutes the rest. */}
        <ul className="absolute inset-0.5" aria-label="Lesson viewing timeline">
          {spans.map(item => {
            const id = item.row.lessonId;
            const top = tops.get(id) ?? defaultTop;
            return (
              <li key={id}>
                <HoverCard openDelay={100} closeDelay={50} onOpenChange={open => open ? setActive(id) : leave(id)}>
                  <HoverCardTrigger asChild>
                    {/* Outside the window it stays mounted to slide out, but leaves the tab order and the accessibility tree. */}
                    <button type="button" aria-label={describe(item.row).join(". ")} tabIndex={item.to < start ? -1 : undefined} aria-hidden={item.to < start || undefined}
                      onPointerEnter={() => setActive(id)} onPointerLeave={() => leave(id)}
                      className={cn("absolute min-w-6 rounded-full transition-[left,width,top,opacity] duration-500 ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none", FILL[item.state],
                        active && active !== id && "opacity-20", active === id && "z-10")}
                      style={{ left: `${x(item.from)}%`, width: `${x(item.to) - x(item.from)}%`, top: `${top}px`, height: `${LANE_HEIGHT}px` }}>
                      {item.row.extensions.filter(at => at > item.from && at < item.to).map(at => (
                        <span key={at} className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-chart-1" style={{ left: `${((at - item.from) / (item.to - item.from)) * 100}%` }} aria-hidden="true" />
                      ))}
                    </button>
                  </HoverCardTrigger>
                  <HoverCardContent side="top" className="w-72 space-y-4">
                    <LessonCard item={item} />
                  </HoverCardContent>
                </HoverCard>
              </li>
            );
          })}
        </ul>
      </div>
      <Axis start={start} end={now} x={x} />
    </div>
  );
}

const STATUS: Record<Span["state"], { label: string; dot: string }> = {
  completed: { label: "Completed", dot: "bg-chart-4" },
  expired: { label: "Expired before finishing", dot: "bg-amber-500" },
  revoked: { label: "Revoked before finishing", dot: "bg-amber-500" },
  open: { label: "In progress", dot: "bg-chart-4/40" },
};

/** The hover card: the lesson, its status, and its period drawn as a small open-to-end bar. */
function LessonCard({ item }: { item: Span }) {
  const { row } = item;
  const status = STATUS[item.state];
  const days = item.end !== null && row.opened !== null ? Math.round((item.end - row.opened) / DAY) : null;
  const endLabel = item.state === "completed" ? "Watched" : item.state === "expired" ? "Expired" : item.state === "revoked" ? "Revoked" : "Today";
  const endDate = item.state === "open" ? null : item.end;
  const other = [...row.earlierFinishes.map(at => ({ at, label: "Earlier material watched" })),
    ...row.expiries.filter(at => at !== item.end).map(at => ({ at, label: "Access expired" })),
    ...row.revocations.filter(at => at !== item.end).map(at => ({ at, label: "Access revoked" })),
    ...row.extensions.map(at => ({ at, label: "Extended 48 hours" }))].sort((a, b) => a.at - b.at);
  return (
    <>
      <div className="space-y-1">
        <p dir="auto" className="font-medium leading-snug">{row.title}</p>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className={cn("size-2 rounded-full", status.dot)} />{status.label}</p>
      </div>
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className={cn("h-1.5 flex-1 rounded-full", FILL[item.state])} />
          {days !== null && <span className="tabular-nums">{days === 0 ? "Same day" : `${days} ${days === 1 ? "day" : "days"}`}</span>}
        </div>
        <dl className="grid grid-cols-2 gap-2 text-xs">
          <div><dt className="text-muted-foreground">Opened</dt><dd className="tabular-nums">{row.opened === null ? "Not recorded" : date.format(row.opened)}</dd></div>
          <div className="text-right"><dt className="text-muted-foreground">{endLabel}</dt><dd className="tabular-nums">{endDate === null ? item.state === "open" ? "Not finished" : "Not recorded" : date.format(endDate)}</dd></div>
        </dl>
      </div>
      {other.length > 0 && (
        <ul className="space-y-1 border-t pt-3 text-xs">
          {other.map(event => <li key={`${event.label}-${event.at}`} className="flex justify-between gap-3"><span className="text-muted-foreground">{event.label}</span><span className="tabular-nums">{date.format(event.at)}</span></li>)}
        </ul>
      )}
    </>
  );
}

/** The accessible label: title first, then dated facts. */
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
  for (const at of row.extensions) lines.push(`Extended 48 hours ${date.format(at)}`);
  return lines;
}

/** Today and the window's first day at the edges, with weekly (fortnightly when zoomed out) dates between that slide with the zoom. */
function Axis({ start, end, x }: { start: number; end: number; x: (at: number) => number }) {
  const step = (end - start > 45 * DAY ? 14 : 7) * DAY;
  const margin = (end - start) * 0.08;
  const ticks: number[] = [];
  for (let at = end - step; at > end - 90 * DAY; at -= step) ticks.push(at);
  return (
    <div className="relative mx-0.5 h-4 overflow-hidden text-[11px] text-muted-foreground" aria-hidden="true">
      <span className="absolute top-0 left-0 whitespace-nowrap">{day.format(start)}</span>
      {ticks.map(at => (
        <span key={at} className={cn("absolute top-0 -translate-x-1/2 whitespace-nowrap transition-[left,opacity] duration-500 ease-out", (at < start + margin || at > end - margin) && "opacity-0")}
          style={{ left: `${x(at)}%` }}>{day.format(at)}</span>
      ))}
      <span className="absolute top-0 right-0 whitespace-nowrap">{day.format(end)}</span>
    </div>
  );
}
