import { useId, useState } from "react";
import { Area, AreaChart, YAxis } from "recharts";
import { ChartContainer } from "@/components/ui/chart";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Segmented } from "@/components/shared/segmented";
import { Card } from "@/components/ui/card";
import type { Overview } from "../overview";
import { focus, heading } from "./shared";

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();

/** Students with low or declining combined performance. */
export function StudentsToWatch({ students, base }: { students: NonNullable<Overview["watch"]>; base: string }) {
  const gradientId = `watch${useId().replace(/:/g, "")}`;
  const [tab, setTab] = useState<"falling" | "low">("falling");
  const groups = [
    { id: "falling", label: "Falling", empty: "No falling trends", students: students.filter(student => student.change !== null && student.change < 0).sort((a, b) => a.change! - b.change! || a.score - b.score).slice(0, 6) },
    { id: "low", label: "Low average", empty: "No low averages", students: students.filter(student => student.score < 50).sort((a, b) => a.score - b.score).slice(0, 6) },
  ] as const;
  const group = groups.find(group => group.id === tab)!;
  return <Card aria-labelledby="home-watch" className="min-w-0 gap-0 rounded-xl py-0 shadow-none">
    <div className="flex items-center justify-between gap-2 border-b px-5 py-4"><h2 id="home-watch" className={heading}>Students to watch</h2><Segmented label="Students to watch" value={tab} options={groups.map(({ id, label }) => ({ value: id, label }))} onChange={setTab} /></div>
    {/* Fixed to six 60px rows plus five dividers so switching tabs or short lists never resize the row beside it. */}
    <div className="h-[365px]">
    {group.students.length ? <ul className="divide-y">{group.students.map(student => <li key={student.id}>
      <Link href={`${base}/students/${student.id}`} className={`flex items-center gap-3 px-5 py-3 transition-colors hover:bg-muted/40 ${focus}`}>
        <Avatar className="size-8"><AvatarFallback className="text-xs">{initials(student.name)}</AvatarFallback></Avatar>
        <span className="min-w-0 flex-1"><span dir="auto" className="block truncate text-sm font-medium">{student.name}</span><span dir="auto" className="block truncate text-xs text-muted-foreground">{student.level}</span></span>
        <span className="w-20 shrink-0" role="img" aria-label={`Weekly combined performance: ${student.trend.map(point => point.score === null ? "no data" : `${point.score}%`).join(", ")}`}>
          <ChartContainer config={{ score: { label: "Performance", color: "var(--muted-foreground)" } }} className="pointer-events-none h-8 w-full [mask-image:linear-gradient(to_right,transparent,black_45%)]">
            <AreaChart accessibilityLayer={false} data={student.trend} margin={{ top: 3, bottom: 3, left: 3, right: 3 }}>
              <defs><linearGradient id={`${gradientId}-${group.id}-${student.id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--color-score)" stopOpacity={0.28} /><stop offset="100%" stopColor="var(--color-score)" stopOpacity={0} /></linearGradient></defs>
              <YAxis hide domain={[0, 100]} />
              <Area dataKey="score" type="monotone" stroke="var(--color-score)" strokeOpacity={0.7} strokeWidth={1.25} fill={`url(#${gradientId}-${group.id}-${student.id})`} dot={false} isAnimationActive={false} />
            </AreaChart>
          </ChartContainer>
        </span>
        <span className="shrink-0 text-right tabular-nums"><span className="block text-sm font-semibold text-destructive">{Math.round(student.score)}%</span><span className="block text-xs text-muted-foreground">{student.change === null ? "Low performance" : `${student.change > 0 ? "+" : ""}${Math.round(student.change)} pts`}</span></span>
        <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
    </li>)}</ul> : <p className="flex h-full items-center justify-center px-5 text-sm text-muted-foreground">{group.empty}</p>}
    </div>
  </Card>;
}
