import { useState, type CSSProperties, type ReactNode } from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon, ArrowDownRight01Icon, ArrowReloadHorizontalIcon, ArrowUpRight01Icon, BookOpen01Icon, Calendar03Icon,
  Cancel01Icon, CheckmarkCircle02Icon, Clock01Icon, Loading03Icon, Task01Icon, Tick02Icon,
} from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import { cn } from "@/lib/utils";
import { AcademyIcon } from "@/modules/navigation";

import { latestRecap, percent, resultSummary, sameDay, score } from "../metrics";
import type { ParentReport, ReportActivity, ReportAttendanceRow, ReportAttendanceStatus, ReportPage, ReportResult } from "../types";

const DATE = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, weekday: "short", day: "numeric", month: "short" });
const SHORT = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short" });
const formatDate = (iso: string) => DATE.format(new Date(iso));
// Week starts are Cairo calendar dates; format them at midday UTC so they never shift a day.

type Icon = typeof Clock01Icon;
const STATUS: Record<ReportAttendanceStatus, { label: string; icon: Icon; tile: string; text: string; dot: string }> = {
  present: { label: "Present", icon: CheckmarkCircle02Icon, tile: "bg-primary/10 text-primary", text: "text-foreground", dot: "bg-primary" },
  late: { label: "Late", icon: Clock01Icon, tile: "bg-amber-500/10 text-amber-600 dark:text-amber-400", text: "text-amber-700 dark:text-amber-400", dot: "bg-amber-500" },
  absent: { label: "Absent", icon: Cancel01Icon, tile: "bg-destructive/10 text-destructive", text: "text-destructive", dot: "bg-destructive" },
  excused: { label: "Excused", icon: Calendar03Icon, tile: "bg-sky-500/10 text-sky-600 dark:text-sky-400", text: "text-muted-foreground", dot: "bg-sky-500" },
};
const TYPE_LABEL: Record<ReportResult["type"], string> = { exam: "Exam", assignment: "Assignment" };
const ACCESS_LABEL = { locked: "Not unlocked", active: "Open", expired: "Access expired", revoked: "Access removed" } as const;

/** The parent report, shared verbatim by the private link and the staff preview. No staff links. */
export function ParentReportView({ report, loadOlder, announcements }: {
  report: ParentReport; loadOlder: (page: { before: string; beforeId: string }) => Promise<ReportPage>;
  /** Academy announcements for this report, kept apart from the official activity and metrics. */
  announcements?: ReactNode;
}) {
  const exams = resultSummary(report.results, "exam");
  const assignments = resultSummary(report.results, "assignment");
  const attendance = report.attendance;
  const counted = attendance ? attendance.present + attendance.late + attendance.absent : 0;
  const recap = latestRecap(report.latest);
  return (
    <main className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-5 px-4 pt-8 pb-12 sm:px-6 sm:pt-12">
      <header className="flex min-w-0 flex-col gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <AcademyIcon icon={report.academy.icon} />
          </span>
          <p dir="auto" className="min-w-0 truncate text-sm font-medium">{report.academy.name}</p>
        </div>
        <h1 dir="auto" title={report.student.name} className="truncate font-heading text-2xl leading-tight font-semibold tracking-tight sm:text-4xl">{report.student.name}</h1>
      </header>

      {recap.day && (
        <Section title={sameDay(recap.day, new Date().toISOString()) ? "Today" : "Latest update"} aside={<span className="text-sm text-muted-foreground">{formatDate(recap.day)}</span>}>
          <ul className="-my-1 divide-y divide-border/60">{recap.recap.map(item => <ActivityRow key={`${item.kind}:${item.id}`} item={item} />)}</ul>
        </Section>
      )}

      <Section title="Latest activity">
        {recap.earlier.length
          ? <ul className="-my-1 divide-y divide-border/60">{recap.earlier.map(item => <ActivityRow key={`${item.kind}:${item.id}`} item={item} />)}</ul>
          : <Nothing icon={Clock01Icon} title={recap.day ? "Nothing earlier" : "Nothing yet this year"} />}
      </Section>

      {announcements}

      <section aria-label="This year" className={cn("grid grid-cols-2 gap-3", attendance ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
        {attendance && (
          <Stat label="Attendance" value={percent(attendance.rate)}
            detail={counted ? `${attendance.present + attendance.late} of ${counted} sessions` : "No sessions yet"}>
            {counted > 0 && <StatusBar present={attendance.present} late={attendance.late} absent={attendance.absent} />}
          </Stat>
        )}
        <Stat label="Exams" value={percent(exams.average)} detail={exams.count ? `Average of ${exams.count}` : "None announced"} />
        <Stat label="Assignments" value={percent(assignments.average)} detail={assignments.count ? `Average of ${assignments.count}` : "None announced"} />
        <Stat label="Lessons completed" value={`${report.learning.completed}`} suffix={`/ ${report.learning.total}`} detail={report.learning.total ? "Published lessons" : "None published"}>
          {report.learning.total > 0 && <Progress value={(report.learning.completed / report.learning.total) * 100} className="h-1.5" aria-label={`${report.learning.completed} of ${report.learning.total} lessons completed`} />}
        </Stat>
      </section>

      {attendance && <AttendanceSection attendance={attendance} loadOlder={loadOlder} />}

      <div className="grid min-w-0 gap-5 md:grid-cols-2">
        <TrendSection title="Exams" summary={exams} />
        <TrendSection title="Assignments" summary={assignments} />
      </div>

      <LearningSection learning={report.learning} />
    </main>
  );
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <Card className="min-w-0 gap-4 rounded-2xl p-5 dark:shadow-none sm:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-heading text-lg font-semibold tracking-tight">{title}</h2>
        {aside}
      </div>
      {children}
    </Card>
  );
}

function Stat({ label, value, suffix, detail, children }: { label: string; value: string; suffix?: string; detail: string; children?: ReactNode }) {
  return (
    <Card className="min-w-0 gap-2 rounded-2xl p-4 dark:shadow-none sm:p-5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="font-heading text-3xl leading-none font-semibold tabular-nums">
        {value}{suffix && <span className="text-base font-normal text-muted-foreground"> {suffix}</span>}
      </p>
      <div className="mt-auto flex flex-col gap-2 pt-1">
        {children}
        <p className="truncate text-xs text-muted-foreground">{detail}</p>
      </div>
    </Card>
  );
}

function StatusBar({ present, late, absent }: { present: number; late: number; absent: number }) {
  const total = present + late + absent;
  return (
    <div role="img" aria-label={`${present} present, ${late} late, ${absent} absent`} className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
      {([["present", present], ["late", late], ["absent", absent]] as const).map(([status, count]) => count > 0 && (
        <span key={status} className={cn("h-full", STATUS[status].dot)} style={{ width: `${(count / total) * 100}%` }} />
      ))}
    </div>
  );
}

function Nothing({ icon, title }: { icon: Icon; title: string }) {
  return (
    <Empty className="rounded-xl border border-dashed py-8">
      <EmptyHeader className="gap-1">
        <EmptyMedia variant="icon"><HugeiconsIcon icon={icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
        <EmptyTitle className="text-sm font-medium">{title}</EmptyTitle>
      </EmptyHeader>
    </Empty>
  );
}

function Row({ icon, tile, title, meta, outcome }: { icon: Icon; tile: string; title: string; meta: string; outcome: ReactNode }) {
  return (
    <li className="flex min-w-0 items-center gap-3 py-3">
      <span aria-hidden="true" className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", tile)}>
        <HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <p dir="auto" className="truncate text-sm font-medium">{title}</p>
        <p className="truncate text-xs text-muted-foreground">{meta}</p>
      </div>
      <div className="shrink-0 text-right">{outcome}</div>
    </li>
  );
}

function Score({ result }: { result: ReportResult }) {
  return (
    <span className="flex flex-col items-end leading-tight">
      <span className="text-sm font-semibold tabular-nums">{score(result.score)}<span className="font-normal text-muted-foreground">/{score(result.maxScore)}</span></span>
      <span className={cn("text-xs tabular-nums", result.percent < 50 ? "text-destructive" : "text-muted-foreground")}>{percent(result.percent)}</span>
    </span>
  );
}

const Status = ({ status }: { status: ReportAttendanceStatus }) => <span className={cn("text-sm font-medium", STATUS[status].text)}>{STATUS[status].label}</span>;

function ActivityRow({ item }: { item: ReportActivity }) {
  if (item.kind === "attendance") {
    const status = STATUS[item.status];
    return <Row icon={status.icon} tile={status.tile} title={item.title} meta={`Class · ${formatDate(item.date)}${item.mandatory ? "" : " · Optional"}`} outcome={<Status status={item.status} />} />;
  }
  if (item.kind === "recovery") {
    return (
      <Row icon={ArrowReloadHorizontalIcon} tile="bg-primary/10 text-primary" title={item.title}
        meta={`Missed ${formatDate(item.date)} · ${item.lessons} ${item.lessons === 1 ? "lesson" : "lessons"} made up`}
        outcome={<span className="text-sm font-medium text-primary">Made up</span>} />
    );
  }
  const meta = item.corrected
    ? `${TYPE_LABEL[item.type]} · Corrected${item.previousScore === null ? "" : ` from ${score(item.previousScore)}`} · ${formatDate(item.updatedAt)}`
    : `${TYPE_LABEL[item.type]} · ${formatDate(item.announcedAt)}`;
  return <Row icon={Task01Icon} tile="bg-muted text-foreground" title={item.title} meta={meta} outcome={<Score result={item} />} />;
}

function Disclosure({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="-mx-2">
      <CollapsibleTrigger asChild>
        <Button variant="ghost" size="sm" className="text-muted-foreground">
          {label}
          <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={1.5} data-icon="inline-end" className={cn("transition-transform", open && "rotate-180")} aria-hidden="true" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="px-2 pt-1">{children}</CollapsibleContent>
    </Collapsible>
  );
}

const RECENT = 5;
const BLOCKS = 20;

function AttendanceSection({ attendance, loadOlder }: { attendance: NonNullable<ParentReport["attendance"]>; loadOlder: (page: { before: string; beforeId: string }) => Promise<ReportPage> }) {
  const [rows, setRows] = useState<ReportAttendanceRow[]>(attendance.history);
  const [visible, setVisible] = useState(RECENT);
  const [state, setState] = useState<"idle" | "loading" | "error" | "done">(attendance.history.length < BLOCKS ? "done" : "idle");
  const older = async () => {
    const next = visible + BLOCKS;
    const last = rows.at(-1);
    if (rows.length < next && state !== "done" && last) {
      setState("loading");
      const page = await loadOlder({ before: last.startedAt, beforeId: last.sessionId }).catch(() => ({ ok: false as const, reason: "error" as const }));
      if (!page.ok) { setState("error"); return; }
      setRows(current => [...current, ...page.items]);
      setState(page.items.length < 20 ? "done" : "idle");
    }
    setVisible(next);
  };
  const blocks = attendance.history.filter(row => row.mandatory).reverse();
  const tally = [["Present", attendance.present], ["Late", attendance.late], ["Absent", attendance.absent], ["Excused", attendance.excused],
    ...(attendance.recoveries ? [["Made up", attendance.recoveries] as const] : [])] as const;
  return (
    <Section title="Attendance">
      {blocks.length > 0 && (
        <TooltipProvider delayDuration={150}>
          <ol
            style={{ "--count": blocks.length, "--mobile": Math.min(10, blocks.length) } as CSSProperties}
            className="grid grid-cols-[repeat(var(--mobile),minmax(0,1fr))] gap-1 sm:grid-cols-[repeat(var(--count),minmax(0,1fr))]"
            aria-label="Recent mandatory classes, oldest to latest"
          >
            {blocks.map(row => (
              <li key={row.sessionId}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      tabIndex={0}
                      aria-label={`${formatDate(row.startedAt)}: ${STATUS[row.status].label}`}
                      className={cn("block h-5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background", STATUS[row.status].dot)}
                    />
                  </TooltipTrigger>
                  <TooltipContent side="top" sideOffset={6} className="flex-col items-start gap-0.5 px-3 py-2">
                    <span className="font-medium">{STATUS[row.status].label}{row.recovered ? " · Made up" : ""}</span>
                    <span className="text-[11px] opacity-80">{formatDate(row.startedAt)}</span>
                  </TooltipContent>
                </Tooltip>
              </li>
            ))}
          </ol>
        </TooltipProvider>
      )}
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {tally.map(([label, value]) => (
          <div key={label} className="flex items-baseline gap-1.5"><dt className="text-muted-foreground">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>
        ))}
      </dl>
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">Recent classes</h3>
        {rows.length ? (
          <ul className="divide-y divide-border/60">
            {rows.slice(0, visible).map(row => (
              <li key={row.sessionId} className="flex min-w-0 items-center gap-3 py-2.5">
                <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", STATUS[row.status].dot)} />
                <div className="min-w-0 flex-1">
                  <p dir="auto" className="truncate text-sm">{row.title}</p>
                  <p className="text-xs text-muted-foreground">{formatDate(row.startedAt)}{row.mandatory ? "" : " · Optional"}{row.recovered ? " · Made up" : ""}</p>
                </div>
                <Status status={row.status} />
              </li>
            ))}
          </ul>
        ) : <Nothing icon={Calendar03Icon} title="No classes yet" />}
        {(rows.length > visible || state !== "done" || visible > RECENT) && (
          <div className="flex flex-wrap items-center gap-2 pt-2">
            {(rows.length > visible || state !== "done") && (
              <Button variant="outline" size="sm" disabled={state === "loading"} onClick={() => void older()}>
                {state === "loading" && <HugeiconsIcon icon={Loading03Icon} strokeWidth={1.5} data-icon="inline-start" className="animate-spin" aria-hidden="true" />}
                Show older classes
              </Button>
            )}
            {visible > RECENT && <Button variant="ghost" size="sm" onClick={() => setVisible(RECENT)}>Hide older classes</Button>}
            {state === "error" && <p role="alert" className="text-sm text-destructive">Couldn’t load older classes.</p>}
          </div>
        )}
      </div>
    </Section>
  );
}

function TrendSection({ title, summary }: { title: string; summary: ReturnType<typeof resultSummary> }) {
  const latest = summary.latest;
  const points = summary.trend.map(item => ({ ...item, rounded: Math.round(item.percent), label: SHORT.format(new Date(item.announcedAt)) }));
  const change = summary.change === null ? 0 : Math.round(summary.change);
  return (
    <Section title={title} aside={latest && <span className="text-sm text-muted-foreground">Average <span className="font-semibold text-foreground tabular-nums">{percent(summary.average)}</span></span>}>
      {latest ? (
        <>
          <div className="flex min-w-0 items-end justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Latest · {formatDate(latest.announcedAt)}</p>
              <p dir="auto" className="truncate text-sm font-medium">{latest.title}</p>
            </div>
            <div className="flex shrink-0 items-baseline gap-2">
              <span className="font-heading text-2xl font-semibold tabular-nums">{score(latest.score)}<span className="text-sm font-normal text-muted-foreground">/{score(latest.maxScore)}</span></span>
              {change !== 0 && (
                <span
                  className={cn("flex items-center text-xs font-medium tabular-nums", change > 0 ? "text-primary" : "text-destructive")}
                  aria-label={`${change > 0 ? "Up" : "Down"} ${Math.abs(change)} points from the previous ${TYPE_LABEL[latest.type].toLowerCase()}`}
                >
                  <HugeiconsIcon icon={change > 0 ? ArrowUpRight01Icon : ArrowDownRight01Icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />
                  {Math.abs(change)}
                </span>
              )}
            </div>
          </div>
          {points.length > 1 && (
            <ChartContainer
              config={{ rounded: { label: "Score", color: "var(--primary)" } }}
              className="aspect-auto h-32 w-full"
              role="img"
              aria-label={`Recent ${title.toLowerCase()}: ${points.map(point => `${point.title}, ${score(point.score)} of ${score(point.maxScore)}`).join("; ")}`}
            >
              <AreaChart data={points} accessibilityLayer margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={value => `${value}%`} tickLine={false} axisLine={false} width={36} tick={{ fontSize: 11 }} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} tick={{ fontSize: 11 }} />
                <ChartTooltip
                  cursor={{ stroke: "var(--border)" }}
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
                <Area dataKey="rounded" type="monotone" stroke="var(--color-rounded)" fill="var(--color-rounded)" fillOpacity={0.1} strokeWidth={2} dot={{ r: 3, strokeWidth: 0, fill: "var(--color-rounded)" }} activeDot={{ r: 5 }} isAnimationActive={false} />
              </AreaChart>
            </ChartContainer>
          )}
          <Disclosure label="Recent scores">
            <ul className="divide-y divide-border/60">
              {[...summary.trend].reverse().map(item => (
                <li key={item.id} className="flex min-w-0 items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p dir="auto" className="truncate text-sm">{item.title}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(item.announcedAt)}{item.corrected ? " · Corrected" : ""}</p>
                  </div>
                  <Score result={item} />
                </li>
              ))}
            </ul>
          </Disclosure>
        </>
      ) : <Nothing icon={Task01Icon} title={`No ${title.toLowerCase()} announced yet`} />}
    </Section>
  );
}

function LearningSection({ learning }: { learning: ParentReport["learning"] }) {
  return (
    <Section title="Learning" aside={learning.total > 0 && <span className="text-sm text-muted-foreground"><span className="font-semibold text-foreground tabular-nums">{learning.completed}</span> of {learning.total} lessons completed</span>}>
      {learning.total ? (
        <>
          <Progress value={(learning.completed / learning.total) * 100} className="h-2" aria-label={`${learning.completed} of ${learning.total} lessons completed`} />
          <Disclosure label="Lesson breakdown">
            <ul className="divide-y divide-border/60">
              {learning.lessons.map(lesson => {
                const done = lesson.totalItems > 0 && lesson.completedItems === lesson.totalItems;
                return (
                  <li key={lesson.id} className="flex min-w-0 items-center gap-3 py-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex min-w-0 items-center justify-between gap-3">
                        <p dir="auto" className="truncate text-sm font-medium">{lesson.title ?? "Untitled lesson"}</p>
                        {done
                          ? <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary"><HugeiconsIcon icon={Tick02Icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />Completed</span>
                          : <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{lesson.completedItems} of {lesson.totalItems}</span>}
                      </div>
                      <Progress value={lesson.totalItems ? (lesson.completedItems / lesson.totalItems) * 100 : 0} className="h-1" aria-hidden="true" />
                      <p className="text-xs text-muted-foreground">{ACCESS_LABEL[lesson.access]}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Disclosure>
        </>
      ) : <Nothing icon={BookOpen01Icon} title="No published lessons yet" />}
    </Section>
  );
}
