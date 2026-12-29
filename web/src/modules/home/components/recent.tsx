import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowUpRight01Icon, TeachingIcon } from "@hugeicons/core-free-icons";
import { HomeEmpty } from "./empty";
import Link from "@/components/shared/link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatAcademyRelative } from "@/lib/academy-time";
import type { Overview } from "../overview";
import { focus, heading } from "./shared";

/** Latest ended sessions with their attendance; drafts are labelled rather than mixed with official results. */
export function RecentSessions({ sessions, base }: { sessions: NonNullable<Overview["recent"]>; base: string }) {
  return <Card aria-labelledby="home-recent" className="h-full min-w-0 gap-0 rounded-xl py-0 dark:shadow-none">
    <div className="flex items-center justify-between gap-2 border-b px-5 py-3"><h2 id="home-recent" className={heading}>Recent sessions</h2><Button asChild variant="outline" size="sm"><Link href={`${base}/attendance`}>All sessions<HugeiconsIcon icon={ArrowUpRight01Icon} strokeWidth={1.5} aria-hidden="true" /></Link></Button></div>
    {sessions.length ? <ul className="divide-y">{sessions.map(session => {
      const percent = session.counted ? Math.round(session.attended / session.counted * 100) : null;
      return <li key={session.id}><Link href={`${base}/attendance/${session.id}`} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-5 py-3 transition-colors hover:bg-muted/40 sm:grid-cols-[minmax(0,1fr)_auto_minmax(6rem,10rem)_3rem] ${focus}`}>
        <span className="flex min-w-0 items-center gap-2"><span dir="auto" className="truncate text-sm font-medium">{session.title}</span>{!session.finalized && <Badge variant="outline" className="shrink-0">Draft</Badge>}</span>
        <time dateTime={session.startedAt} className="whitespace-nowrap text-right text-xs text-muted-foreground tabular-nums sm:text-left">{formatAcademyRelative(session.startedAt)}</time>
        <span className="flex items-center gap-2"><span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-[var(--chart-2)]" style={{ width: `${percent ?? 0}%` }} /></span><span className="w-8 text-right text-xs text-muted-foreground tabular-nums">{session.attended}/{session.counted}</span></span>
        <span className="text-right text-sm font-semibold tabular-nums">{percent === null ? "—" : `${percent}%`}</span>
      </Link></li>;
    })}</ul> : <HomeEmpty icon={TeachingIcon} title="No ended sessions yet" className="flex-1" />}
  </Card>;
}
