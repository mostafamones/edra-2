
import { useState } from "react";
import { Segmented } from "@/components/shared/segmented";
import { Bar, Cell, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { IconChartBar } from "@/components/shared/icons";

import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";

const config = { students: { label: "Students", color: "var(--chart-2)" } } satisfies ChartConfig;

/** How many students scored in each tenth of the total, from their percentages (0–100). */
const buckets = (scores: number[]) => Array.from({ length: 10 }, (_, index) => ({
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

const marksConfig = { percent: { label: "Average", color: "var(--chart-2)" } } satisfies ChartConfig;
const percent = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

/** Bars under half marks stand out: they are where students lost the most. */
const barColor = (value: number) => (value < 50 ? "var(--destructive)" : "var(--color-percent)");

function BarTooltip({ active, payload }: { active?: boolean; payload?: { payload: MarkBar }[] }) {
  const bar = payload?.[0]?.payload;
  if (!active || !bar) return null;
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

export function ScoreDistribution({ scores, className, breakdown }: { scores?: number[]; className?: string; breakdown?: Breakdown }) {
  const [selected, setSelected] = useState<Grouping>("distribution");
  if (!scores) return <Skeleton className="h-80 rounded-xl" />;
  const options = ([
    { value: "distribution", label: "Distribution", count: scores.length },
    { value: "questions", label: "Questions", count: breakdown?.questions.length },
    { value: "parts", label: "Parts", count: breakdown?.parts.length },
  ] as const).filter(option => option.count);
  const grouping = options.find(option => option.value === selected)?.value ?? options[0]?.value ?? "distribution";
  const shown = grouping === "distribution" ? [] : breakdown?.[grouping] ?? [];
  return (
    <Card className={className}>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-sm font-medium">{options.length === 1 && grouping !== "distribution" ? `Scores by ${grouping === "parts" ? "part" : "question"}` : "Scores"}</CardTitle>
        {options.length > 1 && <CardAction>
          <Segmented<Grouping> label="Score view" value={grouping} onChange={setSelected} options={options} className="max-sm:[&_button]:px-2 max-sm:[&_button]:text-xs" />
        </CardAction>}
      </CardHeader>
      <CardContent>
        {shown.length > 0 ? (
          <ChartContainer config={marksConfig} className="aspect-auto h-58 w-full">
            <BarChart data={shown} margin={{ top: 8, right: 4, left: -16, bottom: 0 }} accessibilityLayer>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} interval={0} />
              <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(value: number) => `${value}%`} tickLine={false} axisLine={false} />
              <ChartTooltip cursor={false} content={<BarTooltip />} />
              <Bar dataKey="percent" radius={4} maxBarSize={48} className="cursor-pointer"
                onClick={(_, index) => { const bar = shown[index]; if (bar) breakdown?.onSelect(grouping === "questions" ? "question" : "part", bar.id); }}>
                {shown.map((bar) => <Cell key={bar.id} fill={barColor(bar.percent)} />)}
              </Bar>
            </BarChart>
          </ChartContainer>
        ) : scores.length === 0 ? (
          <Empty className="min-h-58 p-6">
            <EmptyHeader className="gap-1">
              <EmptyMedia variant="icon"><IconChartBar aria-hidden="true" /></EmptyMedia>
              <EmptyTitle>No marks yet</EmptyTitle>
              <EmptyDescription>The spread of scores shows here as students are marked.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ChartContainer config={config} className="aspect-auto h-58 w-full">
            <BarChart data={buckets(scores)} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} accessibilityLayer>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="range" tickLine={false} axisLine={false} tickMargin={8} interval={0} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={24} />
              <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
              <Bar dataKey="students" fill="var(--color-students)" radius={4} maxBarSize={48} />
            </BarChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}
