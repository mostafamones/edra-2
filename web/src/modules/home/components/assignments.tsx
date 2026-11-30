import { memo, useMemo } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowUpRight01Icon, AssignmentsIcon } from "@hugeicons/core-free-icons";
import { HomeEmpty } from "./empty";
import Link from "@/components/shared/link";
import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import type { Overview } from "../overview";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";

// Due dates are instants; label them on the academy calendar day.
const day = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: ACADEMY_TIME_ZONE });
const config = { average: { label: "Average", color: "var(--chart-2)" } } satisfies ChartConfig;
/** Matches the assignment workspace: averages under half stand out. */
const barColor = (value: number) => (value < 50 ? "var(--destructive)" : "var(--color-average)");

/** Average marked percentage of the latest marked assignments, oldest to newest. */
export const AssignmentPerformance = memo(function AssignmentPerformance({ items, base }: { items: NonNullable<Overview["assignments"]>; base: string }) {
  const marked = items.reduce((total, item) => total + item.marked, 0);
  const overall = marked ? Math.round(items.reduce((total, item) => total + item.average * item.marked, 0) / marked) : null;
  const series = useMemo(() => items.map(item => ({ ...item, label: day.format(new Date(item.at)) })), [items]);
  return <Card aria-labelledby="home-assignments" className="h-full min-w-0 gap-2 rounded-xl pt-4 pb-2 shadow-none">
    <div className="flex flex-wrap items-start justify-between gap-4 px-5">
      <div className="space-y-1">
        <h2 id="home-assignments" className="text-sm text-muted-foreground">Performance</h2>
        {overall !== null && <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="font-heading text-4xl font-semibold tabular-nums tracking-tight">{overall}%</span><span className="text-sm text-muted-foreground tabular-nums">{items.length} {items.length === 1 ? "assignment" : "assignments"}</span></p>}
      </div>
      <Button asChild variant="outline" size="sm"><Link href={`${base}/assignments`}>Assignments<HugeiconsIcon icon={ArrowUpRight01Icon} strokeWidth={1.5} aria-hidden="true" /></Link></Button>
    </div>
    {items.length ? <ChartContainer config={config} className="aspect-auto h-56 w-full px-1 xl:h-auto xl:min-h-48 xl:flex-1" role="img" aria-label={`Assignment averages: ${items.map(item => `${item.title}, ${Math.round(item.average)}%, ${item.marked} of ${item.recipients} marked`).join("; ")}`}>
      <BarChart data={series} accessibilityLayer barCategoryGap="8%" margin={{ left: 4, right: 16, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={value => `${value}%`} tickLine={false} axisLine={false} width={40} tick={{ fontSize: 11 }} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={10} minTickGap={24} tick={{ fontSize: 11 }} />
        <ChartTooltip cursor={{ fill: "var(--muted)", opacity: 0.5 }} content={({ active, payload }) => {
          const item = payload?.[0]?.payload as (typeof series)[number] | undefined;
          return active && item ? <div className="grid max-w-64 gap-0.5 rounded-lg border bg-background px-3 py-2 text-xs shadow-xl">
            <span dir="auto" className="font-medium">{item.title}</span><span className="text-muted-foreground">{item.label}</span>
            <span className="text-muted-foreground">Average <span className="font-medium text-foreground tabular-nums">{Math.round(item.average)}%</span> · {item.marked} of {item.recipients} marked</span>
            {item.below > 0 && <span className="text-destructive">{item.below} below 50%</span>}
          </div> : null;
        }} />
        <Bar dataKey="average" radius={[2, 2, 0, 0]} maxBarSize={40} isAnimationActive={false}>
          {series.map(item => <Cell key={item.id} fill={barColor(item.average)} />)}
        </Bar>
      </BarChart>
    </ChartContainer> : <HomeEmpty icon={AssignmentsIcon} title="No marked assignments yet" className="flex-1" />}
  </Card>;
});
