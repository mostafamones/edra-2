import Link from "@/components/shared/link";
import { useId } from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowUpRight01Icon, Task01Icon } from "@hugeicons/core-free-icons";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { Badge } from "@/components/ui/badge";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { ACADEMY_TIME_ZONE, formatAcademyLong } from "@/lib/academy-time";
import { assessmentTrend, type StudentResult } from "./trends";

const TYPES: Record<string, string> = { assignment: "Assignments", exam: "Exams", all: "Assessments" };
const DAY_LABEL = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: ACADEMY_TIME_ZONE });

/** Home-matched assessment area trend paired with the named latest announced result. */
export function ResultsChart({
  items,
  kind,
  href,
  sampled = false,
}: {
  items: StudentResult[];
  kind: string;
  /** Where a result opens; `null` leaves the title as text. */
  href: (kind: string, id: string) => string | null;
  sampled?: boolean;
}) {
  const gradientId = `res${useId().replace(/:/g, "")}`;
  const { points, latest, previous } = assessmentTrend(items, kind);
  const series = points.map(point => ({
    ...point,
    rounded: Math.round(point.percent),
    dateLabel: DAY_LABEL.format(new Date(point.at)),
  }));

  if (!latest) {
    return (
      <Empty className="min-h-44 rounded-lg border border-dashed py-10">
        <EmptyHeader className="gap-1">
          <EmptyMedia variant="icon"><HugeiconsIcon icon={Task01Icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
          <EmptyTitle className="text-sm font-medium">No announced {(TYPES[kind] ?? "assessments").toLowerCase()} in these records</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  }

  const latestHref = href(latest.kind, latest.id);
  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/40 px-4 py-3">
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs text-muted-foreground">
            Latest announced {latest.kind}{sampled ? " in these records" : ""} · <time dateTime={latest.at}>{formatAcademyLong(latest.at)}</time>{latest.academy && <> · <span dir="auto">{latest.academy}</span></>}
          </p>
          {latestHref ? (
            <Link
              dir="auto"
              className="inline-flex max-w-full items-center gap-1 break-words rounded text-sm font-semibold hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              href={latestHref}
            >
              <span className="truncate">{latest.title}</span>
              <HugeiconsIcon icon={ArrowUpRight01Icon} strokeWidth={1.5} className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          ) : <p dir="auto" className="truncate text-sm font-semibold">{latest.title}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <span className="font-heading text-xl font-semibold tabular-nums">{latest.score}</span>
          <Badge variant={latest.percent < 50 ? "destructive" : "secondary"} className="tabular-nums">{Math.round(latest.percent)}%</Badge>
          {previous && (
            <span
              className="hidden text-xs text-muted-foreground tabular-nums sm:inline"
              aria-label={`Previous ${Math.round(previous.percent)}%, latest ${Math.round(latest.percent)}%`}
            >
              {Math.round(previous.percent)}% → {Math.round(latest.percent)}%
            </span>
          )}
        </div>
      </div>

      <ChartContainer
        config={{ rounded: { label: "Announced score", color: "var(--chart-2)" } }}
        className="aspect-auto h-52 max-h-96 w-full xl:h-auto xl:min-h-52 xl:flex-1"
        role="img"
        aria-label={`Recent announced ${kind === "all" ? "assessment" : kind} scores: ${points.map(point => `${point.title}, ${point.score}`).join("; ")}`}
      >
        <AreaChart data={series} accessibilityLayer margin={{ left: 0, right: 12, top: 12, bottom: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-rounded)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--color-rounded)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={value => `${value}%`} tickLine={false} axisLine={false} width={40} tick={{ fontSize: 11 }} />
          <XAxis dataKey="dateLabel" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} tick={{ fontSize: 11 }} />
          <ChartTooltip
            cursor={{ stroke: "var(--border)" }}
            content={({ active, payload }) => {
              const point = payload?.[0]?.payload as (typeof series)[number] | undefined;
              if (!active || !point) return null;
              return (
                <div className="grid max-w-64 gap-0.5 rounded-lg border bg-background px-3 py-2 text-xs shadow-xl">
                  <span dir="auto" className="font-semibold">{point.title}</span>
                  <span className="text-muted-foreground">{formatAcademyLong(point.at)}{point.academy && <> · <span dir="auto">{point.academy}</span></>}</span>
                  <span className="mt-0.5 font-medium tabular-nums">
                    {point.score} · <span className={point.percent < 50 ? "text-destructive" : undefined}>{point.rounded}%</span>
                  </span>
                </div>
              );
            }}
          />
          <Area
            dataKey="rounded"
            type="monotone"
            stroke="var(--color-rounded)"
            strokeWidth={1.75}
            fill={`url(#${gradientId})`}
            dot={({ cx, cy, payload }) => {
              if (cx == null || cy == null) return <g />;
              const below = (payload as (typeof series)[number]).percent < 50;
              return (
                <circle
                  key={(payload as (typeof series)[number]).id}
                  cx={cx}
                  cy={cy}
                  r={below ? 4 : 3}
                  fill={below ? "var(--destructive)" : "var(--color-rounded)"}
                  strokeWidth={0}
                />
              );
            }}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ChartContainer>
    </div>
  );
}
