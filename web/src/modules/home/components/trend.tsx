import { memo, useMemo, useState } from "react";
import { Calendar03Icon } from "@hugeicons/core-free-icons";
import { Card } from "@/components/ui/card";
import { HomeEmpty } from "./empty";
import { FluidAreaChart, type AreaSeries } from "@/components/shared/fluid-charts";
import { Segmented } from "@/components/shared/segmented";
import { rate, type Week } from "../overview";
import { weekLabel } from "./shared";

type Range = "4" | "8" | "12";
const ranges = [{ value: "4", label: "4w" }, { value: "8", label: "8w" }, { value: "12", label: "12w" }] satisfies { value: Range; label: string }[];
const statuses = ["attended", "excused", "absent"] as const;
const config = {
  attended: { label: "Present", color: "var(--chart-2)" },
  excused: { label: "Excused", color: "var(--muted-foreground)" },
  absent: { label: "Absent", color: "var(--destructive)" },
} as const;

type ShownWeek = Week & { label: string; rate: number | null; attended: number };

const SERIES: readonly AreaSeries<ShownWeek>[] = statuses.map((status) => ({
  key: status,
  label: config[status].label,
  color: config[status].color,
  value: (week) => week[status],
  strokeWidth: 1.5,
  fillTopOpacity: 0.25,
  fillBottomOpacity: 0.02,
}));

/** Official marks per week by status, present and late as one series. Range changes only slice the loaded twelve weeks. */
/** `compact` lowers the minimum chart height so it can share the column with Performance. */
export const AttendanceTrend = memo(function AttendanceTrend({ weeks, compact = false }: { weeks: Week[]; compact?: boolean }) {
  const [range, setRange] = useState<Range>("8");
  const shown = useMemo<ShownWeek[]>(
    () => weeks.slice(-Number(range)).map(week => ({ ...week, label: weekLabel.format(new Date(week.week)), rate: rate([week]), attended: week.present + week.late })),
    [weeks, range],
  );
  const overall = rate(shown);
  const sessions = shown.reduce((total, week) => total + week.sessions, 0);
  const marked = shown.some(week => week.present + week.late + week.absent + week.excused > 0);
  return <Card aria-labelledby="home-trend" className="h-full min-w-0 gap-4 rounded-xl pb-4 dark:shadow-none">
    <div className="flex flex-wrap items-start justify-between gap-4 px-6">
      <div className="space-y-1">
        <h2 id="home-trend" className="text-sm text-muted-foreground">Attendance</h2>
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="font-heading text-4xl font-semibold tabular-nums tracking-tight">{overall === null ? "—" : `${overall}%`}</span><span className="text-sm text-muted-foreground tabular-nums">{sessions} finalized {sessions === 1 ? "session" : "sessions"}</span></p>
      </div>
      <Segmented label="Range" value={range} options={ranges} onChange={setRange} />
    </div>
    {marked ? (
      <FluidAreaChart
        data={shown}
        series={SERIES}
        label={(week) => week.label}
        yAxisWidth={36}
        showLegend
        className={`h-72 w-full px-2 xl:h-auto xl:flex-1 ${compact ? "xl:min-h-48" : "xl:min-h-72"}`}
        ariaLabel={`Weekly attendance: ${shown.map(week => `${week.label}, ${week.rate === null ? "no finalized sessions" : `${week.rate}%, ${week.absent} absent`}`).join("; ")}`}
        renderTooltip={(week) => (
          <div className="grid min-w-40 gap-1 rounded-lg border bg-background px-3 py-2 text-xs shadow-xl">
            <span className="font-medium">Week of {week.label}</span>
            {statuses.map(status => <span key={status} className="flex items-center justify-between gap-4"><span className="flex items-center gap-1.5 text-muted-foreground"><span className="size-2 rounded-full" style={{ background: config[status].color }} />{config[status].label}</span><span className="font-medium tabular-nums">{week[status]}</span></span>)}
            <span className="mt-1 flex justify-between gap-4 border-t pt-1 text-muted-foreground"><span>{week.sessions} {week.sessions === 1 ? "session" : "sessions"}</span><span className="font-medium text-foreground tabular-nums">{week.rate === null ? "—" : `${week.rate}%`}</span></span>
          </div>
        )}
      />
    ) : <HomeEmpty icon={Calendar03Icon} title={`No finalized sessions in the last ${range} weeks`} className="flex-1" />}
  </Card>;
});
