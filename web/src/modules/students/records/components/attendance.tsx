import Link from "@/components/shared/link";
import { useId, useState, type CSSProperties } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon } from "@hugeicons/core-free-icons";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { QueryContent } from "@/components/shared/query-content";
import { Segmented } from "@/components/shared/segmented";
import { attendanceInsights, loadStudentAttendance, studentAttendanceSummary } from "@/modules/attendance";
import { formatAcademyLong } from "@/lib/academy-time";
import { attendanceWindowRate, weeklyAttendanceTrend } from "../overview";

type AttendanceData = Awaited<ReturnType<typeof loadStudentAttendance>>;
type Range = "4" | "8" | "12" | "all";

const RANGES: { value: Range; label: string }[] = [
  { value: "4", label: "4w" },
  { value: "8", label: "8w" },
  { value: "12", label: "12w" },
  { value: "all", label: "All" },
];
const WEEK_LABEL = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const COLORS: Record<string, string> = {
  present: "bg-primary",
  late: "bg-chart-3",
  absent: "bg-destructive",
  excused: "bg-chart-2",
  unknown: "bg-muted",
};
const CHART_CONFIG = {
  rate: { label: "Attendance rate", color: "var(--chart-2)" },
} satisfies ChartConfig;

/** Home-matched attendance trend chart paired with recent mandatory session pills and full history. */
export function StudentAttendance({ query, base }: { query: UseQueryResult<AttendanceData, Error>; base: string }) {
  const gradientId = `att${useId().replace(/:/g, "")}`;
  const [history, setHistory] = useState(false);
  const [rangeOverride, setRangeOverride] = useState<Range | null>(null);

  const rows = query.data;
  const summary = rows ? studentAttendanceSummary(rows) : null;
  const weeks = rows ? weeklyAttendanceTrend(rows) : [];
  const defaultRange: Range = weeks.slice(-8).some(week => week.counted > 0) ? "8" : "all";
  const range = rangeOverride ?? defaultRange;

  const sliced = range === "all" ? weeks : weeks.slice(-Number(range));
  const series = sliced.map(week => ({
    ...week,
    label: WEEK_LABEL.format(new Date(`${week.week}T00:00:00Z`)),
  }));
  const rangeRate = attendanceWindowRate(sliced);
  const rangeAttended = sliced.reduce((sum, week) => sum + week.attended, 0);
  const rangeCounted = sliced.reduce((sum, week) => sum + week.counted, 0);
  const rangeSessions = sliced.reduce((sum, week) => sum + week.sessions, 0);
  const hasMarkedInRange = sliced.some(week => week.counted > 0);

  const recent = rows?.filter(row => row.mandatory).slice(0, 20).reverse() ?? [];
  const insights = !query.error && rows ? attendanceInsights(rows) : [];

  return (
    <Card id="student-attendance" className="scroll-mt-24 gap-4 rounded-xl pb-4 shadow-none" aria-labelledby="student-attendance-title">
      <Collapsible open={history} onOpenChange={setHistory}>
        <div className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5 sm:px-6">
          <div className="space-y-1">
            <h2 id="student-attendance-title" className="text-sm text-muted-foreground">Attendance</h2>
            {summary && (
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-heading text-4xl font-semibold tabular-nums tracking-tight">
                  {rangeRate === null ? "—" : `${rangeRate}%`}
                </span>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {rangeCounted > 0
                    ? `${rangeAttended} of ${rangeCounted} mandatory · ${rangeSessions} ${rangeSessions === 1 ? "session" : "sessions"}`
                    : `${summary.present + summary.late + summary.absent} finalized mandatory`}
                </span>
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {weeks.length > 0 && <Segmented label="Attendance range" value={range} options={RANGES} onChange={setRangeOverride} />}
            {!!rows?.length && (
              <CollapsibleTrigger asChild>
                <Button variant="outline" size="sm">{history ? "Hide sessions" : "Session history"}</Button>
              </CollapsibleTrigger>
            )}
          </div>
        </div>

        <div className="px-5 pt-4 sm:px-6">
          <QueryContent query={query} label="attendance" isEmpty={data => !data.length} emptyTitle="No finalized attendance">
            {data => (
              <div className="space-y-5">
                {hasMarkedInRange ? (
                  <ChartContainer
                    config={CHART_CONFIG}
                    className="aspect-auto h-56 w-full"
                    role="img"
                    aria-label={`Weekly mandatory attendance: ${series.filter(w => w.rate !== null).map(w => `${w.label}, ${w.rate}%`).join("; ")}`}
                  >
                    <AreaChart data={series} accessibilityLayer margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
                      <defs>
                        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--color-rate)" stopOpacity={0.28} />
                          <stop offset="100%" stopColor="var(--color-rate)" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={value => `${value}%`} tickLine={false} axisLine={false} width={40} tick={{ fontSize: 11 }} />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={10} minTickGap={20} tick={{ fontSize: 11 }} />
                      <ChartTooltip
                        cursor={{ stroke: "var(--border)" }}
                        content={({ active, payload }) => {
                          const week = payload?.[0]?.payload as (typeof series)[number] | undefined;
                          if (!active || !week) return null;
                          return (
                            <div className="grid min-w-44 gap-1 rounded-lg border bg-background px-3 py-2 text-xs shadow-xl">
                              <span className="font-medium">Week of {week.label}</span>
                              <span className="flex justify-between gap-4 text-muted-foreground">
                                <span>Mandatory rate</span>
                                <span className="font-semibold text-foreground tabular-nums">{week.rate === null ? "—" : `${week.rate}%`}</span>
                              </span>
                              <div className="mt-0.5 grid grid-cols-2 gap-x-3 gap-y-0.5 border-t pt-1 text-muted-foreground">
                                <span>Present: <strong className="font-medium text-foreground tabular-nums">{week.present}</strong></span>
                                <span>Late: <strong className="font-medium text-foreground tabular-nums">{week.late}</strong></span>
                                <span>Absent: <strong className="font-medium text-foreground tabular-nums">{week.absent}</strong></span>
                                <span>Excused: <strong className="font-medium text-foreground tabular-nums">{week.excused}</strong></span>
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Area
                        dataKey="rate"
                        type="monotone"
                        stroke="var(--color-rate)"
                        strokeWidth={1.75}
                        fill={`url(#${gradientId})`}
                        connectNulls
                        dot={{ r: 3, fill: "var(--color-rate)", strokeWidth: 0 }}
                        activeDot={{ r: 4 }}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ChartContainer>
                ) : (
                  <Empty className="min-h-40 rounded-lg border border-dashed py-8">
                    <EmptyHeader className="gap-1">
                      <EmptyMedia variant="icon"><HugeiconsIcon icon={Calendar03Icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
                      <EmptyTitle className="text-sm font-medium">
                        {range === "all" ? "No finalized mandatory sessions" : `No finalized mandatory sessions in the last ${range} weeks`}
                      </EmptyTitle>
                    </EmptyHeader>
                    {range !== "all" && weeks.some(w => w.counted > 0) && (
                      <EmptyContent>
                        <Button size="sm" variant="outline" onClick={() => setRangeOverride("all")}>Show all weeks</Button>
                      </EmptyContent>
                    )}
                  </Empty>
                )}

                {summary && (
                  <div className="space-y-2.5 border-t pt-4">
                    {recent.length > 0 && (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span>Recent mandatory sessions</span>
                          <span className="tabular-nums">
                            <time dateTime={recent[0].session_started_at}>{formatAcademyLong(recent[0].session_started_at)}</time>
                            {" – "}
                            <time dateTime={recent.at(-1)!.session_started_at}>{formatAcademyLong(recent.at(-1)!.session_started_at)}</time>
                          </span>
                        </div>
                        <ol
                          style={{ "--session-count": recent.length, "--mobile-columns": Math.min(10, recent.length) } as CSSProperties}
                          className="grid grid-cols-[repeat(var(--mobile-columns),minmax(0,1fr))] gap-1 sm:grid-cols-[repeat(var(--session-count),minmax(0,1fr))]"
                          aria-label="Recent mandatory sessions, oldest to latest"
                        >
                          {recent.map(row => (
                            <li key={row.session_id}>
                              <Link
                                href={`${base}/attendance/${row.session_id}`}
                                title={`${formatAcademyLong(row.session_started_at)}: ${row.status}`}
                                aria-label={`${formatAcademyLong(row.session_started_at)}: ${row.status}`}
                                className={`block h-5 rounded-md ring-offset-background transition-opacity hover:opacity-75 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${COLORS[row.status]}`}
                              />
                            </li>
                          ))}
                        </ol>
                      </>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <dl className="flex flex-wrap gap-x-4 gap-y-1">
                        {[["Present", summary.present], ["Late", summary.late], ["Absent", summary.absent], ["Excused", summary.excused]].map(([label, count]) => (
                          <div key={label} className="flex items-center gap-1.5">
                            <dt className="order-2">{String(label).toLowerCase()}</dt>
                            <dd className="order-1 font-medium text-foreground tabular-nums">{count}</dd>
                          </div>
                        ))}
                      </dl>
                      {summary.unknown > 0 && <span>{summary.unknown} finalized Unknown · excluded from rate</span>}
                    </div>
                  </div>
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
                        {insight.evidence.map(row => (
                          <li key={row.session_id}>
                            <Link href={`${base}/attendance/${row.session_id}`} className="flex flex-wrap justify-between gap-2 rounded py-2 text-xs hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                              <time dateTime={row.session_started_at}>{formatAcademyLong(row.session_started_at)}</time>
                              <span className="capitalize">{row.status}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </CollapsibleContent>
                  </Collapsible>
                ))}

                <CollapsibleContent className="border-t pt-3">
                  <ul className="divide-y">
                    {data.slice(0, 20).map(row => (
                      <li key={row.session_id}>
                        <Link href={`${base}/attendance/${row.session_id}`} className="flex flex-wrap justify-between gap-2 rounded py-2.5 text-sm hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                          <time dateTime={row.session_started_at}>{formatAcademyLong(row.session_started_at)}</time>
                          <span className="capitalize text-muted-foreground">{row.status}{!row.mandatory && " · Optional"}</span>
                        </Link>
                      </li>
                    ))}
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
