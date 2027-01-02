import { useState } from "react";
import { Sparkline } from "@/components/shared/sparkline";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, UserCheck01Icon } from "@hugeicons/core-free-icons";
import { HomeEmpty } from "./empty";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Segmented } from "@/components/shared/segmented";
import { Card } from "@/components/ui/card";
import type { Overview } from "../overview";
import { focus, heading } from "./shared";

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();

const falling = (student: NonNullable<Overview["watch"]>[number]) => student.change !== null && student.change < 0;
const low = (student: NonNullable<Overview["watch"]>[number]) => student.score < 50;
/** Rows the longer tab would fill. */
export const watchLength = (students: NonNullable<Overview["watch"]>) => Math.max(students.filter(falling).length, students.filter(low).length);

const WATCH_DOMAIN = [0, 100] as const;

/** Students with low or declining combined performance. */
/** `onOpen` previews a student in place; modified clicks still follow the record link. */
export function StudentsToWatch({ students, base, rows = 6, onOpen }: { students: NonNullable<Overview["watch"]>; base: string; rows?: number; onOpen?: (id: string) => void }) {
  const [tab, setTab] = useState<"falling" | "low">("falling");
  const groups = [
    { id: "falling", label: "Falling", empty: "No falling trends", students: students.filter(falling).sort((a, b) => a.change! - b.change! || a.score - b.score).slice(0, rows) },
    { id: "low", label: "Low average", empty: "No low averages", students: students.filter(low).sort((a, b) => a.score - b.score).slice(0, rows) },
  ] as const;
  const group = groups.find(group => group.id === tab)!;
  return <Card aria-labelledby="home-watch" className="min-w-0 gap-0 rounded-xl py-0 dark:shadow-none">
    <div className="flex items-center justify-between gap-2 border-b px-5 py-4"><h2 id="home-watch" className={heading}>Students to watch</h2><Segmented label="Students to watch" value={tab} options={groups.map(({ id, label }) => ({ value: id, label }))} onChange={setTab} /></div>
    {/* Fixed to `rows` 60px rows plus dividers so switching tabs or short lists never resize the row beside it. */}
    <div style={{ height: rows * 61 - 1 }}>
    {group.students.length ? <ul className="divide-y">{group.students.map(student => <li key={student.id}>
      <Link href={`${base}/students/${student.id}`} onClick={event => { if (onOpen && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) { event.preventDefault(); onOpen(student.id); } }} className={`flex items-center gap-3 px-5 py-3 transition-colors hover:bg-muted/40 ${focus}`}>
        <Avatar className="size-8"><AvatarFallback className="text-xs text-foreground">{initials(student.name)}</AvatarFallback></Avatar>
        <span className="min-w-0 flex-1"><span dir="auto" className="block truncate text-sm font-medium">{student.name}</span><span dir="auto" className="block truncate text-xs text-muted-foreground">{student.level}</span></span>
        <span className="h-8 w-20 shrink-0" role="img" aria-label={`Weekly combined performance: ${student.trend.map(point => point.score === null ? "no data" : `${point.score}%`).join(", ")}`}>
          <Sparkline values={student.trend.map(point => point.score)} domain={WATCH_DOMAIN} connectNulls={false} className="size-full" />
        </span>
        <span className="shrink-0 text-right text-sm font-semibold text-destructive tabular-nums">{group.id === "falling" ? `${Math.round(student.change!)} pts` : `${Math.round(student.score)}%`}</span>
        <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
    </li>)}</ul> : <HomeEmpty icon={UserCheck01Icon} title={group.empty} className="h-full" />}
    </div>
  </Card>;
}
