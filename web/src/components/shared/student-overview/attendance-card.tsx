import Link from "@/components/shared/link";
import { useState, type CSSProperties } from "react";
import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Calendar03Icon } from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Segmented } from "@/components/shared/segmented";
import { studentAttendanceSummary, type AttendanceStatus } from "@/modules/attendance";
import { ACADEMY_TIME_ZONE, formatAcademyLong } from "@/lib/academy-time";

/** The fields the card reads; staff and student rows both map onto it. */
export type AttendanceCardRow = { session_id: string; session_started_at: string; status: string; mandatory: boolean; academy?: string };
type BlockScope = "recent" | "all";

const RECENT_LIMIT = 20;
const SCOPE_OPTIONS: { value: BlockScope; label: string }[] = [
  { value: "recent", label: "Recent" },
  { value: "all", label: "All" },
];
const BLOCK_DATE = new Intl.DateTimeFormat("en-GB", {
  timeZone: ACADEMY_TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
});

const STATUS_BLOCKS: Record<AttendanceStatus, string> = {
  present: "bg-primary",
  late: "bg-chart-2",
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

/**
 * Mandatory attendance summary with recent or full wrapped session blocks and status breakdown.
 * `rows` undefined shows `fallback` (loading or error); `sessionHref` makes each block a link.
 */
export function AttendanceCard({ rows, fallback, sessionHref, onViewAll }: { rows: AttendanceCardRow[] | undefined; fallback?: ReactNode; sessionHref?: (id: string) => string; onViewAll?: () => void }) {
  const [scope, setScope] = useState<BlockScope>("recent");

  const summary = rows ? studentAttendanceSummary(rows) : null;
  const mandatory = rows?.filter(row => row.mandatory) ?? [];
  const hasMore = mandatory.length > RECENT_LIMIT;
  const shown = (hasMore && scope === "recent" ? mandatory.slice(0, RECENT_LIMIT) : mandatory).slice().reverse();
  const attended = summary ? summary.present + summary.late : 0;
  const counted = summary ? attended + summary.absent : 0;

  return (
    <Card id="student-attendance" className="scroll-mt-24 gap-3 rounded-xl py-5" aria-labelledby="student-attendance-title">
      <div className="space-y-1 px-5 sm:px-6">
        <div className="flex items-center justify-between gap-4">
          <h2 id="student-attendance-title" className="text-sm text-muted-foreground">Attendance</h2>
          <div className="flex flex-wrap items-center gap-2">
            {hasMore && (
              <Segmented
                label="Attendance sessions"
                value={scope}
                options={SCOPE_OPTIONS}
                onChange={setScope}
              />
            )}
            {onViewAll && rows && rows.length > 0 && (
              <Button size="sm" variant="outline" onClick={onViewAll}>
                View all
                <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
        {summary && rows && rows.length > 0 && (
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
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
            {shown.length > 0 && (
              <p className="text-xs text-muted-foreground tabular-nums">
                <time dateTime={shown[0].session_started_at}>{BLOCK_DATE.format(new Date(shown[0].session_started_at))}</time>
                {shown.length > 1 && (
                  <>
                    {" – "}
                    <time dateTime={shown.at(-1)!.session_started_at}>{BLOCK_DATE.format(new Date(shown.at(-1)!.session_started_at))}</time>
                  </>
                )}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="px-5 sm:px-6">
        {!rows ? fallback : shown.length > 0 && summary ? (
            <div className="space-y-3">
              <TooltipProvider delayDuration={150}>
                <ol
                  style={{
                    "--session-count": Math.min(RECENT_LIMIT, shown.length),
                    "--mobile-columns": Math.min(10, shown.length),
                  } as CSSProperties}
                  className="grid grid-cols-[repeat(var(--mobile-columns),minmax(0,1fr))] gap-1 sm:grid-cols-[repeat(var(--session-count),minmax(0,1fr))]"
                  aria-label={scope === "all" && hasMore ? "All mandatory sessions, oldest to latest" : "Recent mandatory sessions, oldest to latest"}
                >
                  {shown.map(row => {
                    const status = row.status as AttendanceStatus;
                    const label = STATUS_LABELS[status] ?? row.status;
                    return (
                      <li key={row.session_id}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Block
                              href={sessionHref?.(row.session_id)}
                              aria-label={`${formatAcademyLong(row.session_started_at)}${row.academy ? `, ${row.academy}` : ""}: ${label}`}
                              className={cn(
                                "block h-5 rounded-md transition-opacity duration-150 hover:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                                STATUS_BLOCKS[status] ?? STATUS_BLOCKS.unknown,
                              )}
                            />
                          </TooltipTrigger>
                          <TooltipContent side="top" sideOffset={6} className="flex-col items-start gap-0.5 px-3 py-2">
                            <span className="flex items-center gap-1.5 font-medium">
                              <span className={cn("size-2 rounded-full", STATUS_BLOCKS[status] ?? STATUS_BLOCKS.unknown)} aria-hidden="true" />
                              {label}
                            </span>
                            <span className="text-[11px] opacity-80">{formatAcademyLong(row.session_started_at)}</span>
                            {row.academy && <span dir="auto" className="text-[11px] opacity-80">{row.academy}</span>}
                          </TooltipContent>
                        </Tooltip>
                      </li>
                    );
                  })}
                </ol>
              </TooltipProvider>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-muted-foreground">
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
            <Empty className="min-h-28 rounded-lg border border-dashed py-6">
              <EmptyHeader className="gap-1">
                <EmptyMedia variant="icon"><HugeiconsIcon icon={Calendar03Icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
                <EmptyTitle className="text-sm font-medium">No finalized mandatory sessions</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
      </div>
    </Card>
  );
}

/** A session block: a link when the viewer can open the session, otherwise a focusable span for the tooltip. */
function Block({ href, ...props }: { href?: string; className: string; "aria-label": string }) {
  return href ? <Link href={href} {...props} /> : <span tabIndex={0} role="img" {...props} />;
}
