import { useState } from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { cn } from "@/lib/utils";
import { formatCairoDate, type AdminOverview } from "../../types";
import { hours, signed, toneOf, total, TONES, type Metric, type Point, type Range } from "./model";

const METRICS: { key: Metric; label: string }[] = [
  { key: "sessions", label: "Sessions" },
  { key: "hoursWatched", label: "Hours watched" },
  { key: "accounts", label: "New accounts" },
  { key: "studentRecords", label: "New students" },
  { key: "assessments", label: "New assessments" },
];

/** One large chart; the metric tabs carry each series' total and change, the chart draws the selected one. */
export function OverviewActivity({ data, range, current, previous, className }: {
  data: AdminOverview;
  range: Range;
  current: Point[];
  previous: Point[];
  className?: string;
}) {
  const [selected, setSelected] = useState<Metric>("sessions");
  const trackingStart = data.hoursWatched.trackingStartDateCairo;
  const unavailable = (key: Metric) => key !== "hoursWatched" ? null
    : data.series.today < trackingStart ? `Tracking starts ${formatCairoDate(trackingStart)}`
      : range === "24h" ? "Recorded per day; choose 7d or longer" : null;
  const format = (key: Metric, value: number) => (key === "hoursWatched" ? `${hours(value).toFixed(1)}h` : value.toLocaleString());

  const label = METRICS.find((metric) => metric.key === selected)!.label;
  const message = unavailable(selected);
  const rows = current.map((point, index) => ({
    label: point.label,
    date: point.date,
    value: point[selected] ?? 0,
    prior: previous[index]?.[selected] ?? null,
  }));

  return (
    <section className={cn("flex min-h-[28rem] min-w-0 flex-col gap-2", className)}>
      <h2 className="sr-only">Activity</h2>
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg bg-card">
      <div role="tablist" aria-label="Activity metric" className="grid grid-cols-2 border-b border-border/60 sm:grid-cols-3 lg:grid-cols-5">
        {METRICS.map(({ key, label: tabLabel }) => {
          const sum = total(current, key);
          const delta = sum - total(previous, key);
          const off = unavailable(key);
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={selected === key}
              onClick={() => setSelected(key)}
              className={cn(
                "relative flex flex-col gap-0.5 px-4 py-3 text-left transition-colors hover:bg-muted/40",
                "after:absolute after:inset-x-0 after:bottom-0 after:h-0.5",
                selected === key ? "after:bg-primary" : "after:bg-transparent",
              )}
            >
              <span className="text-xs text-muted-foreground">{tabLabel}</span>
              <span className="flex items-baseline gap-2">
                <span className="font-heading text-xl font-semibold tabular-nums tracking-tight">{off ? "—" : format(key, sum)}</span>
                {!off && (
                  <span className={`text-xs font-medium tabular-nums ${TONES[toneOf(delta)]}`}>
                    {key === "hoursWatched" ? signed(hours(delta), "h") : signed(delta)}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      {message ? (
        <p className="flex flex-1 items-center justify-center px-4 text-center text-sm text-muted-foreground">{message}</p>
      ) : (
        <ChartContainer
          config={{ value: { label, color: "var(--chart-1)" }, prior: { label: "Prior period", color: "var(--muted-foreground)" } }}
          className="aspect-auto min-h-0 w-full flex-1 px-2 pt-4 pb-2"
          role="img"
          aria-label={`${label} against the prior period`}
        >
          <AreaChart data={rows} margin={{ left: 0, right: 12, top: 4, bottom: 0 }}>
            <defs>
              <linearGradient id="admin-activity-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-value)" stopOpacity={0.24} />
                <stop offset="100%" stopColor="var(--color-value)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <YAxis width={40} tickLine={false} axisLine={false} allowDecimals={selected === "hoursWatched"} tick={{ fontSize: 11 }} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={40} tick={{ fontSize: 11 }} />
            <ChartTooltip
              cursor={{ stroke: "var(--border)" }}
              content={({ active, payload }) => {
                const row = payload?.[0]?.payload as (typeof rows)[number] | undefined;
                if (!active || !row) return null;
                return (
                  <div className="grid min-w-40 gap-1 rounded-lg border bg-background px-3 py-2 text-xs shadow-xl tabular-nums">
                    <span className="font-medium">{range === "24h" ? row.label : formatCairoDate(row.date)}</span>
                    <span className="flex justify-between gap-4"><span className="text-muted-foreground">{label}</span>{format(selected, row.value)}</span>
                    {row.prior !== null && <span className="flex justify-between gap-4"><span className="text-muted-foreground">Prior period</span>{format(selected, row.prior)}</span>}
                  </div>
                );
              }}
            />
            <Area type="monotone" dataKey="prior" stroke="var(--color-prior)" strokeOpacity={0.5} strokeDasharray="4 4" strokeWidth={1.5} fill="none" isAnimationActive={false} />
            <Area type="monotone" dataKey="value" stroke="var(--color-value)" strokeWidth={2} fill="url(#admin-activity-fill)" isAnimationActive={false} />
          </AreaChart>
        </ChartContainer>
      )}
      </div>
    </section>
  );
}
