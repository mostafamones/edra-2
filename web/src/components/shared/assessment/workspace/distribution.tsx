import { useState } from "react";
import { Segmented } from "@/components/shared/segmented";
import { FluidBarChart } from "@/components/shared/fluid-charts";
import { IconChartBar } from "@/components/shared/icons";

import { Card, CardAction, CardContent, CardHeader } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** How many students scored in each tenth of the total, from their percentages (0–100). */
const buckets = (scores: number[]) => Array.from({ length: 10 }, (_, index) => ({
  min: index * 10,
  max: index === 9 ? 100 : index * 10 + 9,
  range: `${index * 10}–${index === 9 ? 100 : index * 10 + 9}%`,
  students: scores.filter((score) => Math.min(Math.floor(score / 10), 9) === index).length,
}));

type MarkBar = { id: string; label: string; title: string; percent: number; count: number };
type Grouping = "distribution" | "questions" | "parts";
export type Breakdown = {
  parts: MarkBar[];
  questions: MarkBar[];
  onSelect: (kind: "question" | "part", id: string) => void;
};

const percent = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const PERCENT_TICKS = [0, 25, 50, 75, 100] as const;
const PERCENT_DOMAIN = [0, 100] as const;

/** Bars under half marks stand out: they are where students lost the most. */
const barColor = (value: number) => (value < 50 ? "var(--destructive)" : "var(--chart-2)");

function BarTooltip({ bar }: { bar: MarkBar }) {
  return (
    <div className="grid gap-0.5 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <span className="font-medium">{bar.title}</span>
      <span className="text-muted-foreground">
        Average <span className="font-mono font-medium text-foreground tabular-nums">{percent.format(bar.percent)}%</span>
        {" · "}{bar.count} student{bar.count === 1 ? "" : "s"}
      </span>
      <span className="text-muted-foreground">Select to see who lost marks</span>
    </div>
  );
}

export function ScoreDistribution({ scores, className, breakdown, onSelectRange }: {
  scores?: number[];
  className?: string;
  breakdown?: Breakdown;
  onSelectRange?: (min: number, max: number) => void;
}) {
  const [selected, setSelected] = useState<Grouping>("distribution");
  if (!scores) return <Skeleton className="min-h-80 flex-1 rounded-xl" />;
  const options = ([
    { value: "distribution", label: "Distribution", count: scores.length },
    { value: "questions", label: "Questions", count: breakdown?.questions.length },
    { value: "parts", label: "Parts", count: breakdown?.parts.length },
  ] as const).filter(option => option.count);
  const grouping = options.find(option => option.value === selected)?.value ?? options[0]?.value ?? "distribution";
  const shown = grouping === "distribution" ? [] : breakdown?.[grouping] ?? [];
  const distribution = buckets(scores);
  return (
    <Card className={cn("flex flex-1 flex-col", className)}>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{options.length === 1 && grouping !== "distribution" ? `Scores by ${grouping === "parts" ? "part" : "question"}` : "Scores"}</h3>
        {options.length > 1 && <CardAction>
          <Segmented<Grouping> label="Score view" value={grouping} onChange={setSelected} options={options} className="max-sm:[&_button]:px-2 max-sm:[&_button]:text-xs" />
        </CardAction>}
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        {shown.length > 0 ? (
          <FluidBarChart
            data={shown}
            itemKey={(bar) => bar.id}
            label={(bar) => bar.label}
            value={(bar) => bar.percent}
            color={(bar) => barColor(bar.percent)}
            yTicks={PERCENT_TICKS}
            yDomain={PERCENT_DOMAIN}
            formatY={(value) => `${value}%`}
            yAxisWidth={42}
            maxBarWidth={48}
            maxXTicks={10}
            barRadiusClass="rounded"
            showHoverCursor={false}
            dashedGrid={false}
            className="min-h-58 w-full flex-1"
            onSelect={(bar) => breakdown?.onSelect(grouping === "questions" ? "question" : "part", bar.id)}
            barAriaLabel={(bar) => `${bar.title}: ${percent.format(bar.percent)}% average`}
            renderTooltip={(bar) => <BarTooltip bar={bar} />}
          />
        ) : scores.length === 0 ? (
          <Empty className="min-h-58 flex-1 p-6">
            <EmptyHeader className="gap-1">
              <EmptyMedia variant="icon"><IconChartBar aria-hidden="true" /></EmptyMedia>
              <EmptyTitle>No marks yet</EmptyTitle>
              <EmptyDescription>The spread of scores shows here as students are marked.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <FluidBarChart
            data={distribution}
            itemKey={(bucket) => bucket.range}
            label={(bucket) => bucket.range}
            value={(bucket) => bucket.students}
            color={() => "var(--chart-2)"}
            yAxisWidth={28}
            maxBarWidth={48}
            maxXTicks={10}
            barRadiusClass="rounded"
            showHoverCursor={false}
            dashedGrid={false}
            className="min-h-58 w-full flex-1"
            onSelect={onSelectRange ? (bucket) => { if (bucket.students > 0) onSelectRange(bucket.min, bucket.max); } : undefined}
            barAriaLabel={(bucket) => `${bucket.range}: ${bucket.students} student${bucket.students === 1 ? "" : "s"}`}
            renderTooltip={(bucket) => (
              <div className="grid min-w-32 gap-1 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
                <span className="font-medium">{bucket.range}</span>
                <span className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <span className="size-2.5 rounded-[2px]" style={{ background: "var(--chart-2)" }} />
                    Students
                  </span>
                  <span className="font-mono font-medium text-foreground tabular-nums">{bucket.students.toLocaleString()}</span>
                </span>
              </div>
            )}
          />
        )}
      </CardContent>
    </Card>
  );
}
