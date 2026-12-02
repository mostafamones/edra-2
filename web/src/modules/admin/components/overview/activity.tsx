import { Area, AreaChart, XAxis, YAxis } from "recharts";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { formatCairoDate, type AdminOverview } from "../../types";
import { AdminSection } from "../section";
import { hours, signed, toneOf, total, TONES, type Metric, type Point, type Range } from "./model";

type Series = { key: Metric; label: string; color: string };

const METRICS: Series[] = [
  { key: "sessions", label: "Sessions", color: "var(--chart-1)" },
  { key: "hoursWatched", label: "Hours watched", color: "var(--chart-2)" },
  { key: "accounts", label: "New accounts", color: "var(--chart-3)" },
  { key: "studentRecords", label: "New students", color: "var(--chart-4)" },
  { key: "academies", label: "New academies", color: "var(--chart-5)" },
  { key: "assessments", label: "New assessments", color: "var(--chart-1)" },
];

/** Small multiples: every series at once, each against the prior period as a dashed line. */
export function OverviewActivity({ data, range, current, previous, className }: {
  data: AdminOverview;
  range: Range;
  current: Point[];
  previous: Point[];
  className?: string;
}) {
  return (
    <AdminSection title="Activity" bare className={className}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {METRICS.map((series) => (
          <ActivityChart key={series.key} series={series} data={data} range={range} current={current} previous={previous} />
        ))}
      </div>
    </AdminSection>
  );
}

function ActivityChart({ series, data, range, current, previous }: {
  series: Series;
  data: AdminOverview;
  range: Range;
  current: Point[];
  previous: Point[];
}) {
  const { key, label, color } = series;
  const isHours = key === "hoursWatched";
  const notStarted = isHours && data.series.today < data.hoursWatched.trackingStartDateCairo;
  const dailyOnly = isHours && range === "24h";
  const sum = total(current, key);
  const delta = sum - total(previous, key);
  const format = (value: number) => (isHours ? `${hours(value).toFixed(1)}h` : value.toLocaleString());
  const rows = current.map((point, index) => ({
    label: point.label,
    date: point.date,
    value: point[key] ?? 0,
    prior: previous[index]?.[key] ?? null,
  }));
  const message = notStarted
    ? `Tracking starts ${formatCairoDate(data.hoursWatched.trackingStartDateCairo)}`
    : dailyOnly ? "Recorded per day; choose 7d or longer" : null;

  return (
    <Card className="gap-0 rounded-xl p-0 shadow-none">
      <div className="flex flex-col gap-0.5 px-4 pt-4">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className="flex items-baseline gap-2">
          <span className="font-heading text-2xl font-semibold tabular-nums tracking-tight">{message ? "—" : format(sum)}</span>
          {!message && (
            <span className={`text-xs font-medium tabular-nums ${TONES[toneOf(delta)]}`}>
              {isHours ? signed(hours(delta), "h") : signed(delta)}
            </span>
          )}
        </span>
      </div>
      {message ? (
        <p className="flex h-28 items-center justify-center px-4 text-center text-xs text-muted-foreground">{message}</p>
      ) : (
        <ChartContainer
          config={{ value: { label, color }, prior: { label: "Prior period", color: "var(--muted-foreground)" } }}
          className="aspect-auto h-28 w-full px-1"
          role="img"
          aria-label={`${label} against the prior period`}
        >
          <AreaChart data={rows} margin={{ left: 0, right: 0, top: 8, bottom: 0 }}>
            <defs>
              <linearGradient id={`admin-activity-${key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-value)" stopOpacity={0.24} />
                <stop offset="100%" stopColor="var(--color-value)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <YAxis hide domain={[0, "dataMax"]} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={48} tick={{ fontSize: 10 }} />
            <ChartTooltip
              cursor={{ stroke: "var(--border)" }}
              content={({ active, payload }) => {
                const row = payload?.[0]?.payload as (typeof rows)[number] | undefined;
                if (!active || !row) return null;
                return (
                  <div className="grid min-w-36 gap-1 rounded-lg border bg-background px-3 py-2 text-xs shadow-xl tabular-nums">
                    <span className="font-medium">{range === "24h" ? row.label : formatCairoDate(row.date)}</span>
                    <span className="flex justify-between gap-4"><span className="text-muted-foreground">{label}</span>{format(row.value)}</span>
                    {row.prior !== null && <span className="flex justify-between gap-4"><span className="text-muted-foreground">Prior period</span>{format(row.prior)}</span>}
                  </div>
                );
              }}
            />
            <Area type="monotone" dataKey="prior" stroke="var(--color-prior)" strokeOpacity={0.5} strokeDasharray="4 4" strokeWidth={1.25} fill="none" isAnimationActive={false} />
            <Area type="monotone" dataKey="value" stroke="var(--color-value)" strokeWidth={1.75} fill={`url(#admin-activity-${key})`} isAnimationActive={false} />
          </AreaChart>
        </ChartContainer>
      )}
    </Card>
  );
}
