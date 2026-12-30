import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowUpRight01Icon, Task01Icon } from "@hugeicons/core-free-icons";
import { FluidAreaChart, type AreaSeries } from "@/components/shared/fluid-charts";
import { Badge } from "@/components/ui/badge";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { ACADEMY_TIME_ZONE, formatAcademyLong } from "@/lib/academy-time";
import { assessmentTrend, type StudentResult } from "./trends";

const TYPES: Record<string, string> = { assignment: "Assignments", exam: "Exams", all: "Assessments" };
const DAY_LABEL = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: ACADEMY_TIME_ZONE });
const TICKS = [0, 50, 100] as const;
const DOMAIN = [0, 100] as const;

type ResultPoint = ReturnType<typeof assessmentTrend>["points"][number] & { rounded: number; dateLabel: string };

const SERIES: readonly AreaSeries<ResultPoint>[] = [{
  key: "rounded",
  label: "Announced score",
  color: "var(--chart-2)",
  value: (point) => point.rounded,
  strokeWidth: 1.75,
  fillTopOpacity: 0.28,
  fillBottomOpacity: 0.02,
  dot: (point, active) => ({
    color: point.percent < 50 ? "var(--destructive)" : "var(--chart-2)",
    size: active ? 10 : point.percent < 50 ? 8 : 6,
  }),
}];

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
  const { points, latest, previous } = assessmentTrend(items, kind);
  const series: ResultPoint[] = points.map(point => ({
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

      <FluidAreaChart
        data={series}
        series={SERIES}
        label={(point) => point.dateLabel}
        yTicks={TICKS}
        yDomain={DOMAIN}
        formatY={(tick) => `${tick}%`}
        yAxisWidth={44}
        className="h-52 max-h-96 w-full xl:h-auto xl:min-h-52 xl:flex-1"
        ariaLabel={`Recent announced ${kind === "all" ? "assessment" : kind} scores: ${points.map(point => `${point.title}, ${point.score}`).join("; ")}`}
        renderTooltip={(point) => (
          <div className="grid max-w-64 gap-0.5 rounded-lg border bg-background px-3 py-2 text-xs shadow-xl">
            <span dir="auto" className="font-semibold">{point.title}</span>
            <span className="text-muted-foreground">{formatAcademyLong(point.at)}{point.academy && <> · <span dir="auto">{point.academy}</span></>}</span>
            <span className="mt-0.5 font-medium tabular-nums">
              {point.score} · <span className={point.percent < 50 ? "text-destructive" : undefined}>{point.rounded}%</span>
            </span>
          </div>
        )}
      />
    </div>
  );
}
