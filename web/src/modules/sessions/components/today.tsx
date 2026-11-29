import Link from "@/components/shared/link";
import { IconCalendarClock, IconChevronRight, IconPlayerPlay } from "@/components/shared/icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { academyNow, audienceLabel, formatTime, type AudienceLookup } from "@/modules/schedules";
import { useCanonicalHref } from "@/modules/navigation";
import type { LiveSession, PastSession } from "../types";
import type { Upcoming } from "../upcoming";
import { formatClock, sessionAudience, startedByLabel } from "./format";

type Entry =
  | { kind: "done"; at: string; session: PastSession }
  | { kind: "live"; at: string; session: LiveSession }
  | { kind: "upcoming"; at: string; item: Upcoming };

type Props = {
  live: LiveSession[];
  done: PastSession[];
  upcoming: Upcoming[];
  lookup: AudienceLookup | null;
  now: Date;
  pendingId: string | null;
  onStart: (scheduleId: string) => void;
};

const Dot = () => <span aria-hidden="true">·</span>;

/** Today's finished, live and upcoming classes in one list ordered by time on the academy clock. */
export function TodayTimeline({ live, done, upcoming, lookup, now, pendingId, onStart }: Props) {
  const href = useCanonicalHref();
  const today = academyNow(now).slice(0, 10);
  const entries: Entry[] = [
    ...done.map((session) => ({ kind: "done" as const, at: academyNow(new Date(session.startedAt)), session })),
    ...live.map((session) => ({ kind: "live" as const, at: academyNow(new Date(session.startedAt)), session })),
    ...upcoming.map((item) => ({ kind: "upcoming" as const, at: `${today} ${item.startsAt}`, item })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));

  if (entries.length === 0) {
    return (
      <Empty className="min-h-32 rounded-xl border border-dashed border-border py-8">
        <EmptyHeader className="gap-1">
          <EmptyMedia variant="icon"><IconCalendarClock aria-hidden="true" /></EmptyMedia>
          <EmptyTitle>Nothing scheduled today</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <ol className="flex flex-col gap-1">
      {entries.map((entry) => {
        if (entry.kind === "upcoming") {
          const { schedule } = entry.item;
          return (
            <li key={`u-${schedule.id}`} className="flex items-center gap-3">
              <time className="w-16 shrink-0 text-xs text-muted-foreground tabular-nums">{formatTime(entry.item.startsAt)}</time>
              <div className="flex min-w-0 flex-1 items-center gap-3 border-l-2 border-border py-2 pl-3">
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2">
                    <span dir="auto" className="truncate font-medium">{schedule.title}</span>
                    {!schedule.mandatory && <Badge variant="secondary" className="text-[11px]">Optional</Badge>}
                  </div>
                  <div className="flex flex-wrap gap-x-1.5 text-xs text-muted-foreground">
                    {lookup && <><span>{audienceLabel(schedule, lookup)}</span><Dot /></>}
                    <span className="tabular-nums">Until {formatTime(entry.item.endsAt)}</span>
                  </div>
                </div>
                <Button size="sm" variant="outline" onClick={() => onStart(schedule.id)} disabled={pendingId !== null}>
                  <IconPlayerPlay />{pendingId === schedule.id ? "Starting…" : "Start"}
                </Button>
              </div>
            </li>
          );
        }

        const { session } = entry;
        const isLive = entry.kind === "live";
        const minutes = Math.max(0, Math.floor((now.getTime() - new Date(session.startedAt).getTime()) / 60_000));
        return (
          <li key={session.id} className="flex items-center gap-3">
            <time dateTime={session.startedAt} className="w-16 shrink-0 text-xs text-muted-foreground tabular-nums">
              {formatClock(session.startedAt)}
            </time>
            <Link
              href={href(`/app/attendance/${session.id}`)}
              className={`flex min-w-0 flex-1 items-center gap-3 border-l-2 py-2 pl-3 pr-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${
                isLive ? "rounded-r-lg border-primary bg-primary/5 hover:bg-primary/10" : "border-border opacity-60 hover:opacity-100"
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2">
                  {isLive && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-primary motion-safe:animate-pulse" />}
                  <span dir="auto" className="truncate font-medium">{session.scheduleTitle}</span>
                  {isLive && <Badge className="text-[11px]">Live</Badge>}
                  {!session.mandatory && <Badge variant="secondary" className="text-[11px]">Optional</Badge>}
                </div>
                <div className="flex flex-wrap gap-x-1.5 text-xs text-muted-foreground">
                  <span>{sessionAudience(session)}</span><Dot />
                  {entry.kind === "live" ? (
                    <>
                      <span className="tabular-nums">{minutes} min in</span><Dot />
                      <span className="tabular-nums">Closes {formatClock(entry.session.autoEndAt)}</span><Dot />
                      <span>{startedByLabel(session.startedByName)}</span><Dot />
                      <span className="tabular-nums">{session.rosterCount} {session.mandatory ? "expected" : "eligible"}</span>
                    </>
                  ) : (
                    <>
                      <span className="tabular-nums">Ended {formatClock(entry.session.endedAt)}</span><Dot />
                      <span className="tabular-nums">{session.rosterCount} students</span>
                    </>
                  )}
                </div>
              </div>
              <IconChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
