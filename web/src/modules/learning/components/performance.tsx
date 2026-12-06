import { useId } from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { HugeiconsIcon } from "@hugeicons/react";
import { ChartLineData02Icon } from "@hugeicons/core-free-icons";

import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { weeklyResultAverage, type StudentResult } from "@/components/shared/student-overview/trends";

const WEEK = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });

/** Average announced percentage per week across every assessment type, styled like the record's results chart. */
export function PerformanceCard({ items }: { items: StudentResult[] }) {
  const gradientId = `perf${useId().replace(/:/g, "")}`;
  const weeks = weeklyResultAverage(items).map((week) => ({ ...week, label: WEEK.format(new Date(`${week.week}T00:00:00Z`)) }));
  const count = weeks.reduce((sum, week) => sum + week.count, 0);
  const scored = weeks.filter((week) => week.average !== null);
  const overall = count ? Math.round(weeks.reduce((sum, week) => sum + (week.average ?? 0) * week.count, 0) / count) : null;

  return (
    <Card className="flex-1 gap-4 rounded-xl py-5" aria-labelledby="performance-title">
      <div className="space-y-1 px-5 sm:px-6">
        <h2 id="performance-title" className="text-sm text-muted-foreground">Performance</h2>
        {overall !== null && (
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-heading text-4xl font-semibold tabular-nums tracking-tight">{overall}%</span>
            <span className="text-sm text-muted-foreground tabular-nums">{count} {count === 1 ? "result" : "results"}</span>
          </p>
        )}
      </div>
      <div className="flex flex-1 flex-col px-5 sm:px-6">
        {!scored.length ? (
          <Empty className="min-h-44 rounded-lg border border-dashed py-10">
            <EmptyHeader className="gap-1">
              <EmptyMedia variant="icon"><HugeiconsIcon icon={ChartLineData02Icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
              <EmptyTitle className="text-sm font-medium">No announced results</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ChartContainer
            config={{ average: { label: "Weekly average", color: "var(--chart-1)" } }}
            className="aspect-auto h-52 w-full xl:h-auto xl:min-h-52 xl:flex-1"
            role="img"
            aria-label={`Weekly average result: ${scored.map((week) => `week of ${week.label}, ${week.average}%`).join("; ")}`}
          >
            <AreaChart data={weeks} accessibilityLayer margin={{ left: 0, right: 12, top: 12, bottom: 0 }}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-average)" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="var(--color-average)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={(value) => `${value}%`} tickLine={false} axisLine={false} width={40} tick={{ fontSize: 11 }} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} tick={{ fontSize: 11 }} />
              <ChartTooltip
                cursor={{ stroke: "var(--border)" }}
                content={({ active, payload }) => {
                  const week = payload?.[0]?.payload as (typeof weeks)[number] | undefined;
                  if (!active || !week || week.average === null) return null;
                  return (
                    <div className="grid gap-0.5 rounded-lg border bg-background px-3 py-2 text-xs shadow-xl">
                      <span className="font-semibold">Week of {week.label}</span>
                      <span className="font-medium tabular-nums"><span className={week.average < 50 ? "text-destructive" : undefined}>{week.average}%</span> · {week.count} {week.count === 1 ? "result" : "results"}</span>
                    </div>
                  );
                }}
              />
              {/* Weeks without results stay gaps, not 0%. */}
              <Area dataKey="average" type="monotone" stroke="var(--color-average)" strokeWidth={1.75} fill={`url(#${gradientId})`} connectNulls={false} dot={{ r: 3, fill: "var(--color-average)", strokeWidth: 0 }} activeDot={{ r: 5 }} isAnimationActive={false} />
            </AreaChart>
          </ChartContainer>
        )}
      </div>
    </Card>
  );
}
