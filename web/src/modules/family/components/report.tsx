import { useState, type ReactNode } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon, ArrowDownRight01Icon, ArrowUpRight01Icon, BookOpen01Icon, Calendar03Icon, CheckmarkCircle02Icon,
  Clock01Icon, Loading03Icon, Task01Icon,
} from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";

import { percent, resultSummary, score } from "../metrics";
import type { ParentReport, ReportActivity, ReportAttendanceRow, ReportAttendanceStatus, ReportPage, ReportResult } from "../types";

const DATE = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, weekday: "short", day: "numeric", month: "short" });
const SHORT = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short" });
const formatDate = (iso: string) => DATE.format(new Date(iso));
// Week starts are Cairo calendar dates; format them as dates, not instants.
const weekLabel = (date: string) => SHORT.format(new Date(`${date}T12:00:00Z`));

const STATUS: Record<ReportAttendanceStatus, { label: string; variant: "secondary" | "destructive" | "outline" }> = {
  present: { label: "Present", variant: "secondary" },
  late: { label: "Late", variant: "secondary" },
  absent: { label: "Absent", variant: "destructive" },
  excused: { label: "Excused", variant: "outline" },
};
const TYPE_LABEL: Record<ReportResult["type"], string> = { exam: "Exam", assignment: "Assignment" };
const ACCESS_LABEL = { locked: "Locked", active: "Open", expired: "Expired", revoked: "Revoked" } as const;

/** The parent report presentation, shared by the public link and the staff preview. No staff links. */
export function ParentReportView({ report, loadOlder }: { report: ParentReport; loadOlder: (page: { before: string; beforeId: string }) => Promise<ReportPage> }) {
  const exams = resultSummary(report.results, "exam");
  const assignments = resultSummary(report.results, "assignment");
  const year = `${report.year.startYear}–${report.year.startYear + 1}`;
  return (
    <div className="mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-4 px-4 py-6 sm:px-6 sm:py-8">
      <header className="min-w-0 space-y-1">
        <p dir="auto" className="break-words text-sm text-muted-foreground">{report.academy.name}</p>
        <h1 dir="auto" className="break-words font-heading text-2xl leading-tight font-semibold tracking-tight sm:text-3xl">{report.student.name}</h1>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          Academic year {year}
          {report.year.closed && <Badge variant="outline">Closed</Badge>}
        </p>
      </header>

      <Section title="Latest activity">
        {report.latest.length
          ? <ul className="divide-y">{report.latest.map(item => <ActivityRow key={`${item.kind}:${item.id}`} item={item} />)}</ul>
          : <Nothing icon={Clock01Icon} title="No activity yet" />}
      </Section>

      <section aria-label="This year" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {report.attendance && <Stat label="Attendance" value={percent(report.attendance.rate)} />}
        <Stat label="Exam average" value={percent(exams.average)} />
        <Stat label="Assignment average" value={percent(assignments.average)} />
        <Stat label="Units completed" value={`${report.learning.completed} of ${report.learning.total}`} />
      </section>

      {report.attendance && <AttendanceSection attendance={report.attendance} loadOlder={loadOlder} />}

      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        <TrendSection title="Exams" summary={exams} />
        <TrendSection title="Assignments" summary={assignments} />
      </div>

      <LearningSection learning={report.learning} />
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card className="min-w-0 gap-4 rounded-xl p-4 shadow-none sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-heading text-base font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card className="min-w-0 gap-1 rounded-xl px-4 py-3 shadow-none">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="font-heading text-2xl font-semibold tabular-nums">{value}</p>
    </Card>
  );
}

function Nothing({ icon, title }: { icon: typeof Clock01Icon; title: string }) {
  return (
    <Empty className="rounded-lg border border-dashed py-8">
      <EmptyHeader className="gap-1">
        <EmptyMedia variant="icon"><HugeiconsIcon icon={icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
        <EmptyTitle className="text-sm font-medium">{title}</EmptyTitle>
      </EmptyHeader>
    </Empty>
  );
}

function Row({ title, meta, outcome }: { title: string; meta: string; outcome: ReactNode }) {
  return (
    <li className="flex min-w-0 items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p dir="auto" className="break-words text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{meta}</p>
      </div>
      <div className="shrink-0 text-right">{outcome}</div>
    </li>
  );
}

function ResultOutcome({ result }: { result: ReportResult }) {
  return (
    <span className="flex flex-col items-end gap-0.5">
      <span className="text-sm font-semibold tabular-nums">{score(result.score)}/{score(result.maxScore)}</span>
      <span className="text-xs text-muted-foreground tabular-nums">{percent(result.percent)}</span>
    </span>
  );
}

function ActivityRow({ item }: { item: ReportActivity }) {
  if (item.kind === "attendance") {
    return <Row title={item.title} meta={`${formatDate(item.date)}${item.mandatory ? "" : " · Optional"}`} outcome={<Badge variant={STATUS[item.status].variant}>{STATUS[item.status].label}</Badge>} />;
  }
  if (item.kind === "recovery") {
    return <Row title={item.title} meta={`Missed ${formatDate(item.date)} · ${item.units} ${item.units === 1 ? "unit" : "units"} recovered`} outcome={<Badge variant="secondary">Recovered</Badge>} />;
  }
  const meta = item.corrected
    ? `${TYPE_LABEL[item.type]} · Corrected${item.previousScore === null ? "" : ` from ${score(item.previousScore)}`} · ${formatDate(item.updatedAt)}`
    : `${TYPE_LABEL[item.type]} · ${formatDate(item.announcedAt)}`;
  return <Row title={item.title} meta={meta} outcome={<ResultOutcome result={item} />} />;
}

function ValuesToggle({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <Button variant="ghost" size="sm" className="-ml-2">
          <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={1.5} data-icon="inline-start" className={open ? "rotate-180" : undefined} aria-hidden="true" />
          {label}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}

function AttendanceSection({ attendance, loadOlder }: { attendance: NonNullable<ParentReport["attendance"]>; loadOlder: (page: { before: string; beforeId: string }) => Promise<ReportPage> }) {
  const [rows, setRows] = useState<ReportAttendanceRow[]>(attendance.history);
  const [state, setState] = useState<"idle" | "loading" | "error" | "done">(attendance.history.length < 5 ? "done" : "idle");
  const older = async () => {
    const last = rows.at(-1);
    if (!last) return;
    setState("loading");
    const page = await loadOlder({ before: last.startedAt, beforeId: last.sessionId }).catch(() => ({ ok: false as const, reason: "error" as const }));
    if (!page.ok) { setState("error"); return; }
    setRows(current => [...current, ...page.items]);
    setState(page.items.length < 20 ? "done" : "idle");
  };
  const weeks = attendance.weeks.map(week => ({ ...week, label: weekLabel(week.weekStart) }));
  const counts = [
    ["Present", attendance.present], ["Late", attendance.late], ["Absent", attendance.absent], ["Excused", attendance.excused],
    ...(attendance.recoveries ? [["Recovered", attendance.recoveries] as const] : []),
  ] as const;
  return (
    <Section title="Attendance">
      <p className="text-sm text-muted-foreground">
        {counts.map(([label, value], index) => <span key={label}>{index > 0 && " · "}{label} <span className="font-medium text-foreground tabular-nums">{value}</span></span>)}
      </p>
      <ChartContainer
        config={{ attended: { label: "Attended", color: "var(--chart-2)" }, absent: { label: "Absent", color: "var(--destructive)" } }}
        className="aspect-auto h-40 w-full"
        role="img"
        aria-label={`Mandatory sessions by week: ${weeks.map(week => `week of ${week.label}, ${week.attended} attended, ${week.absent} absent`).join("; ")}`}
      >
        <BarChart data={weeks} accessibilityLayer margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={24} tick={{ fontSize: 11 }} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={8} tick={{ fontSize: 11 }} />
          <ChartTooltip content={<ChartTooltipContent />} />
          <Bar dataKey="attended" stackId="week" fill="var(--color-attended)" isAnimationActive={false} />
          <Bar dataKey="absent" stackId="week" fill="var(--color-absent)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ChartContainer>
      <ValuesToggle label="Weekly values">
        <ul className="divide-y text-sm">
          {weeks.map(week => (
            <li key={week.weekStart} className="flex justify-between gap-3 py-1.5">
              <span>Week of {week.label}</span>
              <span className="tabular-nums text-muted-foreground">{week.attended} attended · {week.absent} absent</span>
            </li>
          ))}
        </ul>
      </ValuesToggle>
      <div className="space-y-1">
        <h3 className="text-sm font-medium">Sessions</h3>
        {rows.length ? (
          <ul className="divide-y">
            {rows.map(row => (
              <Row
                key={row.sessionId}
                title={row.title}
                meta={`${formatDate(row.startedAt)}${row.mandatory ? "" : " · Optional"}${row.recovered ? " · Recovered" : ""}`}
                outcome={<Badge variant={STATUS[row.status].variant}>{STATUS[row.status].label}</Badge>}
              />
            ))}
          </ul>
        ) : <Nothing icon={Calendar03Icon} title="No finalized attendance yet" />}
        {state !== "done" && (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button variant="outline" size="sm" disabled={state === "loading"} onClick={() => void older()}>
              {state === "loading" && <HugeiconsIcon icon={Loading03Icon} strokeWidth={1.5} data-icon="inline-start" className="animate-spin" aria-hidden="true" />}
              Older attendance
            </Button>
            {state === "error" && <p role="alert" className="text-sm text-destructive">Couldn’t load older attendance.</p>}
          </div>
        )}
      </div>
    </Section>
  );
}

function TrendSection({ title, summary }: { title: string; summary: ReturnType<typeof resultSummary> }) {
  const latest = summary.latest;
  const points = summary.trend.map(item => ({ ...item, rounded: Math.round(item.percent), label: SHORT.format(new Date(item.announcedAt)) }));
  return (
    <Section title={title} action={latest && <span className="text-sm text-muted-foreground">Average <span className="font-medium text-foreground tabular-nums">{percent(summary.average)}</span></span>}>
      {latest ? (
        <>
          <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg bg-muted/40 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Latest · {formatDate(latest.announcedAt)}</p>
              <p dir="auto" className="break-words text-sm font-medium">{latest.title}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-sm font-semibold tabular-nums">{score(latest.score)}/{score(latest.maxScore)}</span>
              <Badge variant="secondary" className="tabular-nums">{percent(latest.percent)}</Badge>
              {summary.change !== null && Math.round(summary.change) !== 0 && (
                <span className="flex items-center text-xs text-muted-foreground tabular-nums" aria-label={`${summary.change > 0 ? "Up" : "Down"} ${Math.abs(Math.round(summary.change))} points from the previous result`}>
                  <HugeiconsIcon icon={summary.change > 0 ? ArrowUpRight01Icon : ArrowDownRight01Icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />
                  {Math.abs(Math.round(summary.change))}
                </span>
              )}
            </div>
          </div>
          {points.length > 1 && (
            <ChartContainer
              config={{ rounded: { label: "Score", color: "var(--chart-2)" } }}
              className="aspect-auto h-36 w-full"
              role="img"
              aria-label={`Recent ${title.toLowerCase()}: ${points.map(point => `${point.title}, ${score(point.score)} of ${score(point.maxScore)}`).join("; ")}`}
            >
              <AreaChart data={points} accessibilityLayer margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={value => `${value}%`} tickLine={false} axisLine={false} width={36} tick={{ fontSize: 11 }} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} tick={{ fontSize: 11 }} />
                <ChartTooltip
                  content={({ active, payload }) => {
                    const point = payload?.[0]?.payload as (typeof points)[number] | undefined;
                    if (!active || !point) return null;
                    return (
                      <div className="grid max-w-56 gap-0.5 rounded-lg border bg-background px-3 py-2 text-xs shadow-xl">
                        <span dir="auto" className="font-semibold">{point.title}</span>
                        <span className="text-muted-foreground">{formatDate(point.announcedAt)}</span>
                        <span className="font-medium tabular-nums">{score(point.score)}/{score(point.maxScore)} · {point.rounded}%</span>
                      </div>
                    );
                  }}
                />
                <Area dataKey="rounded" type="monotone" stroke="var(--color-rounded)" fill="var(--color-rounded)" fillOpacity={0.12} strokeWidth={1.75} dot={{ r: 3 }} activeDot={{ r: 5 }} isAnimationActive={false} />
              </AreaChart>
            </ChartContainer>
          )}
          <ValuesToggle label="Recent scores">
            <ul className="divide-y">
              {[...summary.trend].reverse().map(item => (
                <Row key={item.id} title={item.title} meta={`${formatDate(item.announcedAt)}${item.corrected ? " · Corrected" : ""}`} outcome={<ResultOutcome result={item} />} />
              ))}
            </ul>
          </ValuesToggle>
        </>
      ) : <Nothing icon={Task01Icon} title={`No announced ${title.toLowerCase()} yet`} />}
    </Section>
  );
}

function LearningSection({ learning }: { learning: ParentReport["learning"] }) {
  return (
    <Section title="Learning">
      {learning.total ? (
        <>
          <div className="space-y-2">
            <p className="text-sm"><span className="font-semibold tabular-nums">{learning.completed} of {learning.total}</span> units completed</p>
            <Progress value={(learning.completed / learning.total) * 100} aria-label={`${learning.completed} of ${learning.total} units completed`} />
          </div>
          <ValuesToggle label="Units">
            <ul className="divide-y">
              {learning.units.map(unit => {
                const done = unit.totalItems > 0 && unit.completedItems === unit.totalItems;
                return (
                  <Row
                    key={unit.id}
                    title={unit.title ?? "Untitled unit"}
                    meta={`${unit.completedItems} of ${unit.totalItems} items · Access ${ACCESS_LABEL[unit.access].toLowerCase()}`}
                    outcome={done
                      ? <span className="flex items-center gap-1 text-xs font-medium"><HugeiconsIcon icon={CheckmarkCircle02Icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />Completed</span>
                      : <span className="text-xs text-muted-foreground">In progress</span>}
                  />
                );
              })}
            </ul>
          </ValuesToggle>
        </>
      ) : <Nothing icon={BookOpen01Icon} title="No published units yet" />}
    </Section>
  );
}
