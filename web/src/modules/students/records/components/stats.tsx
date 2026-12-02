import { useId, type ReactNode } from "react";
import Link from "@/components/shared/link";
import type { UseQueryResult } from "@tanstack/react-query";
import { Area, AreaChart, YAxis } from "recharts";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Card } from "@/components/ui/card";
import { ChartContainer } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { rise } from "@/lib/rise";
import { studentAttendanceSummary } from "@/modules/attendance";
import {
  attendanceWindowRate,
  awaitingMarking,
  learningSnapshot,
  weeklyAttendanceTrend,
  type StudentAssessmentData,
  type StudentAttendanceRow,
  type StudentLearningData,
} from "../overview";
import { assessmentTrend } from "../results";

type Stat = {
  label: string;
  value: string;
  sub: string | null;
  delta?: string | null;
  tone: "up" | "down" | "flat";
  spark: (number | null)[] | null;
  /** A section anchor, or `null` when the card opens `tab` in the progress sheet instead. */
  href: string | null;
  tab?: "assessments" | "units";
  pending?: boolean;
};

const tones = {
  up: "text-emerald-700 dark:text-emerald-400",
  down: "text-destructive",
  flat: "text-muted-foreground",
};
const tone = (delta: number): Stat["tone"] => (delta > 0 ? "up" : delta < 0 ? "down" : "flat");
const signed = (delta: number) => `${delta > 0 ? "+" : ""}${delta}`;
const KIND_LABELS: Record<string, string> = { assignment: "Assignments", exam: "Exams" };

/** Home-matched headline KPI strip with faint full-bleed trend sparklines. */
export function StudentStats({
  physical,
  attendance,
  learning,
  assessments,
  onOpen,
  recordHref,
}: {
  physical: boolean;
  attendance: UseQueryResult<StudentAttendanceRow[], Error>;
  learning: UseQueryResult<StudentLearningData, Error>;
  assessments: UseQueryResult<StudentAssessmentData, Error>;
  onOpen: (tab: "assessments" | "units") => void;
  /** Set inside the progress sheet: attendance links to the record page and assessments opens its tab. */
  recordHref?: string;
}) {
  const stats: Stat[] = [];

  if (physical) {
    const rows = attendance.data;
    const summary = rows ? studentAttendanceSummary(rows) : null;
    const weeks = rows ? weeklyAttendanceTrend(rows) : [];
    const last4 = attendanceWindowRate(weeks.slice(-4));
    const prior4 = attendanceWindowRate(weeks.slice(-8, -4));
    const totalCounted = summary ? summary.present + summary.late + summary.absent : 0;
    const displayRate = last4 ?? (summary?.rate !== null && summary?.rate !== undefined ? Math.round(summary.rate) : null);
    const delta = last4 !== null && prior4 !== null ? last4 - prior4 : null;

    stats.push({
      label: last4 !== null ? "Attendance · 4 weeks" : "Mandatory attendance",
      value: attendance.isError || displayRate === null ? "—" : `${displayRate}%`,
      delta: delta !== null ? `${signed(delta)} pts` : null,
      sub: attendance.isError
        ? "Couldn’t load"
        : delta !== null
          ? "vs prior 4 weeks"
          : totalCounted > 0
            ? `${summary!.present + summary!.late} of ${totalCounted} sessions`
            : "No finalized sessions",
      tone: delta !== null ? tone(delta) : "flat",
      spark: weeks.length ? weeks.slice(-12).map(w => w.rate) : null,
      href: `${recordHref ?? ""}#student-attendance`,
      pending: attendance.isPending && !attendance.isError,
    });
  }

  // Pick the most recently announced assessment type so incompatible types are never averaged together.
  const assessmentItems = assessments.data?.items ?? [];
  const latestByKind = (["assignment", "exam"] as const)
    .map(kind => ({ kind, trend: assessmentTrend(assessmentItems, kind) }))
    .filter(entry => entry.trend.latest !== undefined)
    .sort((a, b) => (b.trend.latest?.timestamp ?? 0) - (a.trend.latest?.timestamp ?? 0));
  const primaryAssessment = latestByKind[0];
  const pendingCount = awaitingMarking(assessmentItems).length;

  stats.push({
    label: primaryAssessment ? `${KIND_LABELS[primaryAssessment.kind]} · avg` : "Assessments",
    value: assessments.isError || !primaryAssessment || primaryAssessment.trend.average === null ? "—" : `${primaryAssessment.trend.average}%`,
    delta: primaryAssessment?.trend.delta !== null && primaryAssessment?.trend.delta !== undefined ? `${signed(primaryAssessment.trend.delta)} pts` : null,
    sub: assessments.isError
      ? "Couldn’t load"
      : primaryAssessment
        ? primaryAssessment.trend.delta !== null
          ? "latest vs previous"
          : `${primaryAssessment.trend.points.length} announced`
        : pendingCount > 0
          ? `${pendingCount} awaiting marking`
          : "No announced results",
    tone: primaryAssessment?.trend.delta !== null && primaryAssessment?.trend.delta !== undefined
      ? tone(primaryAssessment.trend.delta)
      : "flat",
    spark: primaryAssessment ? primaryAssessment.trend.points.map(point => Math.round(point.percent)) : null,
    href: recordHref ? null : "#student-assessments",
    tab: "assessments",
    pending: assessments.isPending && !assessments.isError,
  });

  const snapshot = learning.data ? learningSnapshot(learning.data) : null;
  const unitPct = snapshot && snapshot.total > 0 ? Math.round((snapshot.completed / snapshot.total) * 100) : null;

  stats.push({
    label: "Units completed",
    value: learning.isError || !snapshot ? "—" : `${snapshot.completed} / ${snapshot.total}`,
    delta: unitPct !== null ? `${unitPct}%` : null,
    sub: learning.isError
      ? "Couldn’t load"
      : snapshot
        ? snapshot.total > 0
          ? `${snapshot.started} started`
          : "No published units"
        : null,
    tone: "flat",
    spark: snapshot ? snapshot.unitSeries : null,
    href: null,
    tab: "units",
    pending: learning.isPending && !learning.isError,
  });

  const itemsPct = snapshot && snapshot.items.total > 0 ? Math.round((snapshot.items.completed / snapshot.items.total) * 100) : null;
  const expiredUnfinished = snapshot?.expiredUnfinished.length ?? 0;

  stats.push({
    label: snapshot && snapshot.total > snapshot.loaded ? "Tracked items · loaded" : "Tracked items",
    value: learning.isError || !snapshot ? "—" : `${snapshot.items.completed} / ${snapshot.items.total}`,
    delta: expiredUnfinished > 0 ? `${expiredUnfinished} expired` : itemsPct !== null ? `${itemsPct}%` : null,
    sub: learning.isError
      ? "Couldn’t load"
      : expiredUnfinished > 0
        ? "unfinished"
        : snapshot
          ? snapshot.items.total > 0
            ? `${snapshot.access.active} available ${snapshot.access.active === 1 ? "unit" : "units"}`
            : "No tracked items"
          : null,
    tone: expiredUnfinished > 0 ? "down" : "flat",
    spark: snapshot ? snapshot.unitSeries : null,
    href: null,
    tab: "units",
    pending: learning.isPending && !learning.isError,
  });

  return (
    <div className="grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-2">
      {stats.map((stat, index) => (
        // With an odd count (online students) the assessments card leads and spans the full row.
        <Card key={stat.label} className={`rise-in gap-0 rounded-xl p-0 shadow-none ${stats.length % 2 && index === 0 ? "sm:col-span-2" : ""}`} style={rise(index + 2)}>
          {stat.pending ? (
            <div className="flex flex-col gap-2 px-5 pt-4 pb-5" aria-hidden="true">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-9 w-20" />
              <Skeleton className="h-4 w-32" />
            </div>
          ) : (
            <StatLink
              href={stat.href}
              onClick={() => onOpen(stat.tab!)}
              className="group relative isolate flex flex-1 flex-col gap-1.5 text-left overflow-hidden rounded-xl px-5 pt-4 pb-5 outline-none transition-colors hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              {stat.spark && <Spark values={stat.spark} />}
              <span className="relative flex items-center justify-between gap-2 text-sm text-muted-foreground">
                {stat.label}
                <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
              </span>
              <span className="relative block font-heading text-3xl font-semibold tabular-nums tracking-tight">{stat.value}</span>
              <span className={`relative block h-4 text-xs font-medium tabular-nums ${tones[stat.tone]}`}>
                {stat.delta}
                {stat.sub && <span className="font-normal text-muted-foreground">{stat.delta ? ` ${stat.sub}` : stat.sub}</span>}
              </span>
            </StatLink>
          )}
        </Card>
      ))}
    </div>
  );
}

/** An anchor to a page section or the record page, or a button that opens the progress sheet when there is no section to go to. */
function StatLink({ href, onClick, ...props }: { href: string | null; onClick: () => void; className: string; children: ReactNode }) {
  if (!href) return <button type="button" onClick={onClick} {...props} />;
  return href.startsWith("#") ? <a href={href} {...props} /> : <Link href={href} {...props} />;
}

/** Faint full-bleed trend behind KPI figures, matching HomeStats. */
function Spark({ values }: { values: (number | null)[] }) {
  const id = `spark${useId().replace(/:/g, "")}`;
  const series = values.filter((value): value is number => value !== null).map((value, index) => ({ index, value }));
  if (series.length < 2) return null;
  return (
    <ChartContainer
      config={{ value: { label: "Trend", color: "var(--muted-foreground)" } }}
      className="pointer-events-none absolute right-0 bottom-0 -z-10 aspect-auto h-12 w-4/5 [mask-image:linear-gradient(to_right,transparent,black_45%)]"
      aria-hidden="true"
    >
      <AreaChart accessibilityLayer={false} data={series} margin={{ top: 4, right: 0, bottom: 6, left: 0 }}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-value)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--color-value)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <YAxis hide domain={[0, 100]} />
        <Area dataKey="value" type="monotone" stroke="var(--color-value)" strokeOpacity={0.7} strokeWidth={1.25} fill={`url(#${id})`} connectNulls dot={false} isAnimationActive={false} />
      </AreaChart>
    </ChartContainer>
  );
}
