import Link from "@/components/shared/link";
import { useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon } from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { QueryContent } from "@/components/shared/query-content";
import { Segmented } from "@/components/shared/segmented";
import {
  attendanceInsights,
  loadStudentAttendance,
  studentAttendanceSummary,
  type AttendanceStatus,
} from "@/modules/attendance";
import { ACADEMY_TIME_ZONE, formatAcademyLong } from "@/lib/academy-time";

type AttendanceData = Awaited<ReturnType<typeof loadStudentAttendance>>;
type BlockScope = "recent" | "all";

const RECENT_BLOCK_LIMIT = 20;
const BLOCK_DATE = new Intl.DateTimeFormat("en-GB", {
  timeZone: ACADEMY_TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
});

const STATUS_BLOCKS: Record<AttendanceStatus, string> = {
  present: "bg-primary",
  late: "bg-amber-500",
  absent: "bg-destructive",
  excused: "bg-sky-500",
  unknown: "bg-muted-foreground/30",
};

const STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: "Present",
  late: "Late",
  absent: "Absent",
  excused: "Excused",
  unknown: "Unknown",
};

const BREAKDOWN_STATUSES = ["present", "late", "absent", "excused"] as const;

/** Mandatory session attendance blocks with status breakdown, observed insights, and full session history. */
export function StudentAttendance({ query, base }: { query: UseQueryResult<AttendanceData, Error>; base: string }) {
  const [history, setHistory] = useState(false);
  const [scope, setScope] = useState<BlockScope>("recent");

  const rows = query.data;
  const summary = rows ? studentAttendanceSummary(rows) : null;
  const mandatory = rows?.filter(row => row.mandatory) ?? [];
  const hasMore = mandatory.length > RECENT_BLOCK_LIMIT;
  const shown = (hasMore && scope === "recent" ? mandatory.slice(0, RECENT_BLOCK_LIMIT) : mandatory).slice().reverse();
  const attended = summary ? summary.present + summary.late : 0;
  const counted = summary ? attended + summary.absent : 0;
  const insights = !query.error && rows ? attendanceInsights(rows) : [];

  return (
    <Card id="student-attendance" className="scroll-mt-24 gap-4 rounded-xl pb-5 shadow-none" aria-labelledby="student-attendance-title">
      <Collapsible open={history} onOpenChange={setHistory}>
        <div className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5 sm:px-6">
          <div className="space-y-1">
            <h2 id="student-attendance-title" className="text-sm text-muted-foreground">Attendance</h2>
            {summary && rows && rows.length > 0 && (
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-heading text-4xl font-semibold tabular-nums tracking-tight">
                  {summary.rate === null ? "—" : `${Math.round(summary.rate)}%`}
                </span>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {counted > 0
                    ? `${attended} of ${counted} mandatory`
                    : `${mandatory.length} finalized mandatory`}
                </span>
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasMore && (
              <Segmented
                label="Mandatory sessions shown"
                value={scope}
                options={[
                  { value: "recent", label: `Last ${RECENT_BLOCK_LIMIT}` },
                  { value: "all", label: `All (${mandatory.length})` },
                ]}
                onChange={setScope}
              />
            )}
            {!!rows?.length && (
              <CollapsibleTrigger asChild>
                <Button variant="outline" size="sm">{history ? "Hide sessions" : "Session history"}</Button>
              </CollapsibleTrigger>
            )}
          </div>
        </div>

        <div className="px-5 pt-2 sm:px-6">
          <QueryContent query={query} label="attendance" isEmpty={data => !data.length} emptyTitle="No finalized attendance">
            {data => (
              <div className="space-y-4">
                {shown.length > 0 && summary ? (
                  <div className="space-y-3.5 rounded-xl border border-border/60 bg-muted/25 p-3.5 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{hasMore && scope === "recent" ? `Recent ${RECENT_BLOCK_LIMIT} mandatory sessions` : "Mandatory sessions"}</span>
                      <span className="tabular-nums">
                        <time dateTime={shown[0].session_started_at}>{BLOCK_DATE.format(new Date(shown[0].session_started_at))}</time>
                        {shown.length > 1 && (
                          <>
                            {" – "}
                            <time dateTime={shown.at(-1)!.session_started_at}>{BLOCK_DATE.format(new Date(shown.at(-1)!.session_started_at))}</time>
                          </>
                        )}
                      </span>
                    </div>

                    <TooltipProvider delayDuration={150}>
                      <ol
                        className="grid grid-cols-10 gap-1.5 sm:grid-cols-[repeat(20,minmax(0,1fr))]"
                        aria-label="Mandatory sessions, oldest to latest"
                      >
                        {shown.map((row, index) => {
                          const status = row.status as AttendanceStatus;
                          const label = STATUS_LABELS[status] ?? row.status;
                          const isLatest = index === shown.length - 1;
                          return (
                            <li key={row.session_id} className="min-w-0">
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Link
                                    href={`${base}/attendance/${row.session_id}`}
                                    aria-label={`${formatAcademyLong(row.session_started_at)}: ${label}`}
                                    className={cn(
                                      "block h-9 w-full rounded-md ring-1 ring-inset ring-black/5 transition-[transform,opacity] duration-150 hover:-translate-y-0.5 hover:opacity-85 focus-visible:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none motion-reduce:hover:translate-y-0 dark:ring-white/10",
                                      STATUS_BLOCKS[status] ?? STATUS_BLOCKS.unknown,
                                      isLatest && "ring-foreground/25 dark:ring-foreground/30",
                                    )}
                                  />
                                </TooltipTrigger>
                                <TooltipContent side="top" sideOffset={6} className="flex-col items-start gap-0.5 px-3 py-2">
                                  <span className="flex items-center gap-1.5 font-medium">
                                    <span className={cn("size-2 rounded-full", STATUS_BLOCKS[status] ?? STATUS_BLOCKS.unknown)} aria-hidden="true" />
                                    {label}
                                  </span>
                                  <span className="text-[11px] opacity-80">{formatAcademyLong(row.session_started_at)}</span>
                                </TooltipContent>
                              </Tooltip>
                            </li>
                          );
                        })}
                      </ol>
                    </TooltipProvider>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3 text-xs text-muted-foreground">
                      <dl className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                        {BREAKDOWN_STATUSES.map(status => (
                          <div key={status} className="flex items-center gap-1.5">
                            <span className={cn("order-1 size-2 shrink-0 rounded-full", STATUS_BLOCKS[status])} aria-hidden="true" />
                            <dt className="order-3">{STATUS_LABELS[status].toLowerCase()}</dt>
                            <dd className="order-2 font-medium text-foreground tabular-nums">{summary[status]}</dd>
                          </div>
                        ))}
                      </dl>
                      {summary.unknown > 0 && <span>{summary.unknown} unknown · excluded from rate</span>}
                    </div>
                  </div>
                ) : (
                  <Empty className="min-h-32 rounded-lg border border-dashed py-6">
                    <EmptyHeader className="gap-1">
                      <EmptyMedia variant="icon"><HugeiconsIcon icon={Calendar03Icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
                      <EmptyTitle className="text-sm font-medium">No finalized mandatory sessions</EmptyTitle>
                    </EmptyHeader>
                  </Empty>
                )}

                {insights.slice(0, 1).map(insight => (
                  <Collapsible key={insight.title} className="border-t pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">{insight.title}</p>
                      <CollapsibleTrigger asChild>
                        <Button variant="ghost" size="sm" className="h-7 text-xs">View evidence</Button>
                      </CollapsibleTrigger>
                    </div>
                    <CollapsibleContent>
                      <ul className="mt-2 divide-y">
                        {insight.evidence.map(row => {
                          const status = row.status as AttendanceStatus;
                          return (
                            <li key={row.session_id}>
                              <Link href={`${base}/attendance/${row.session_id}`} className="flex flex-wrap items-center justify-between gap-2 rounded py-2 text-xs hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                                <time dateTime={row.session_started_at}>{formatAcademyLong(row.session_started_at)}</time>
                                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                                  <span className={cn("size-2 rounded-full", STATUS_BLOCKS[status] ?? STATUS_BLOCKS.unknown)} aria-hidden="true" />
                                  <span>{STATUS_LABELS[status] ?? row.status}</span>
                                </span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    </CollapsibleContent>
                  </Collapsible>
                ))}

                <CollapsibleContent className="border-t pt-3">
                  <ul className="divide-y">
                    {data.slice(0, 20).map(row => {
                      const status = row.status as AttendanceStatus;
                      return (
                        <li key={row.session_id}>
                          <Link href={`${base}/attendance/${row.session_id}`} className="flex flex-wrap items-center justify-between gap-2 rounded py-2.5 text-sm hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                            <time dateTime={row.session_started_at}>{formatAcademyLong(row.session_started_at)}</time>
                            <span className="inline-flex items-center gap-2 text-muted-foreground">
                              <span className={cn("size-2 rounded-full", STATUS_BLOCKS[status] ?? STATUS_BLOCKS.unknown)} aria-hidden="true" />
                              <span>{STATUS_LABELS[status] ?? row.status}{!row.mandatory && " · Optional"}</span>
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                  {data.length > 20 && <p className="mt-2 text-xs text-muted-foreground">Showing 20 of {data.length} finalized sessions</p>}
                </CollapsibleContent>
              </div>
            )}
          </QueryContent>
        </div>
      </Collapsible>
    </Card>
  );
}
