import Link from "@/components/shared/link";
import { useId, type CSSProperties } from "react";
import { Area, AreaChart } from "recharts";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Card } from "@/components/ui/card";
import { ChartContainer } from "@/components/ui/chart";
import { rate, type Overview, type Week } from "../overview";
import { focus } from "./shared";

type Stat = { label: string; value: string; change: string | null; tone: "up" | "down" | "flat"; spark: (number | null)[] | null; href: string | null; versus?: string };
type Marked = NonNullable<Overview["assignments"]>;
/** Marked-student weighted average; null when nobody is marked. */
const average = (items: Marked) => { const marked = items.reduce((total, item) => total + item.marked, 0); return marked ? Math.round(items.reduce((total, item) => total + item.average * item.marked, 0) / marked) : null; };
const sum = (weeks: Week[], key: "sessions" | "added") => weeks.reduce((total, week) => total + week[key], 0);
const tones = { up: "text-emerald-700 dark:text-emerald-400", down: "text-destructive", flat: "text-muted-foreground" };
const tone = (delta: number): Stat["tone"] => (delta > 0 ? "up" : delta < 0 ? "down" : "flat");
const signed = (delta: number) => `${delta > 0 ? "+" : ""}${delta}`;

/** Headline numbers: the last four weeks against the four before, with a twelve-week sparkline. */
export function HomeStats({ data, base }: { data: Overview; base: string }) {
  const weeks = data.attendance;
  const last = weeks?.slice(-4) ?? [], before = weeks?.slice(-8, -4) ?? [];
  const now = rate(last), then = rate(before);
  const marks = data.assignments, recent = average(marks?.slice(-4) ?? []), earlier = average(marks?.slice(-8, -4) ?? []);
  const stats: Stat[] = [
    ...(weeks ? [{
      label: "Attendance · 4 weeks", value: now === null ? "—" : `${now}%`, href: `${base}/attendance`,
      ...(now !== null && then !== null ? { change: `${signed(now - then)} pts`, tone: tone(now - then) } : { change: null, tone: "flat" as const }),
      spark: weeks.map(week => rate([week])),
    }, {
      label: "Sessions · 4 weeks", value: String(sum(last, "sessions")), href: `${base}/attendance`,
      change: signed(sum(last, "sessions") - sum(before, "sessions")), tone: tone(sum(last, "sessions") - sum(before, "sessions")),
      spark: weeks.map(week => week.sessions),
    }] : []),
    {
      label: "Active students", value: String(data.students.total), href: `${base}/students`,
      change: weeks ? `${signed(sum(last, "added"))} new` : null, tone: weeks ? tone(sum(last, "added")) : "flat" as const,
      spark: weeks?.map(week => week.added) ?? null,
    },
    ...(marks ? [{
      label: "Assignment average", value: recent === null ? "—" : `${recent}%`, href: `${base}/assignments`,
      ...(recent !== null && earlier !== null ? { change: `${signed(recent - earlier)} pts`, tone: tone(recent - earlier) } : { change: null, tone: "flat" as const }),
      spark: marks.map(item => item.average), versus: "vs prior 4 assignments",
    }] : []),
  ];
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
    {stats.map((stat, index) => {
      const body = <>
        {stat.spark && <Spark values={stat.spark} />}
        <span className="relative flex items-center justify-between gap-2 text-sm text-muted-foreground">{stat.label}{stat.href && <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />}</span>
        <span className="relative block font-heading text-3xl font-semibold tabular-nums tracking-tight">{stat.value}</span>
        <span className={`relative block h-4 text-xs font-medium tabular-nums ${tones[stat.tone]}`}>{stat.change}{stat.change && stat.spark && <span className="font-normal text-muted-foreground"> {stat.versus ?? "vs prior 4 weeks"}</span>}</span>
      </>;
      const box = "relative isolate flex flex-col gap-1.5 overflow-hidden rounded-xl p-5";
      return <Card key={stat.label} className="home-rise gap-0 rounded-xl p-0 shadow-none" style={{ "--rise": index + 1 } as CSSProperties}>
        {stat.href ? <Link href={stat.href} className={`group ${box} transition-colors hover:bg-muted/30 ${focus}`}>{body}<span className="sr-only">Open {stat.label.toLowerCase()}</span></Link> : <div className={box}>{body}</div>}
      </Card>;
    })}
  </div>;
}

/** A faint full-bleed trend behind the figures, read as texture rather than a separate chart. */
function Spark({ values }: { values: (number | null)[] }) {
  const id = `spark${useId().replace(/:/g, "")}`;
  // Weeks without a value are skipped so the texture spans the tile instead of stopping early.
  const series = values.filter(value => value !== null).map((value, index) => ({ index, value }));
  return <ChartContainer config={{ value: { label: "Trend", color: "var(--muted-foreground)" } }} className="pointer-events-none absolute right-0 bottom-0 -z-10 aspect-auto h-12 w-4/5 [mask-image:linear-gradient(to_right,transparent,black_45%)]" aria-hidden="true">
    <AreaChart accessibilityLayer={false} data={series} margin={{ top: 2, right: 0, bottom: 6, left: 0 }}>
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--color-value)" stopOpacity={0.28} /><stop offset="100%" stopColor="var(--color-value)" stopOpacity={0} /></linearGradient></defs>
      <Area dataKey="value" type="monotone" stroke="var(--color-value)" strokeOpacity={0.7} strokeWidth={1.25} fill={`url(#${id})`} connectNulls dot={false} isAnimationActive={false} />
    </AreaChart>
  </ChartContainer>;
}
