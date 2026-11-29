import { useEffect, useState, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { QueryContent } from "@/components/shared/query-content";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import type { LiveSession } from "@/modules/sessions";
import type { Overview } from "./overview";
import { HomeStats } from "./components/stats";
import { AttendanceTrend } from "./components/trend";
import { HomeAlerts } from "./components/alerts";
import { StudentsToWatch, watchLength } from "./components/watch";
import { RecentSessions } from "./components/recent";
import { AssignmentPerformance } from "./components/assignments";

const today = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, weekday: "long", day: "numeric", month: "long" });

type Read<T> = ComponentProps<typeof QueryContent<T>>["query"];

/** Staff dashboard; the only full-width page. Live sessions fail independently of the overview. */
export function HomeView({ name, actions, concerns, academyName, base, live, overview }: {
  name?: string | null; actions?: ReactNode; concerns?: ReactNode; academyName: string; base: string; live: Read<LiveSession[]>; overview: Read<Overview>;
}) {
  const slow = useSlow(overview.isPending);
  const [skeletonGone, setSkeletonGone] = useState(false);
  return <main className="page-shell max-w-none py-[var(--page-padding-x)]" aria-label={academyName}>
    <header className="home-rise flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">{today.format(new Date())}</p>
        <h1 dir="auto" className="font-heading text-2xl font-semibold tracking-tight">Welcome back{name ? `, ${name.split(/\s+/)[0]}` : ""}</h1>
      </div>
      {actions}
    </header>
    {live.error && <QueryContent query={live} label="live sessions" isEmpty={() => false} emptyTitle="No live sessions">{() => null}</QueryContent>}
    <div className="relative flex flex-col gap-(--page-section-gap)">
    {/* A skeleton that was shown fades out over the cards rising in, instead of vanishing. */}
    {slow && !overview.isPending && !skeletonGone && <div className="home-fade-out pointer-events-none absolute inset-x-0 top-0 z-10" onAnimationEnd={event => { if (event.target === event.currentTarget) setSkeletonGone(true); }}><HomeSkeleton /></div>}
    <QueryContent query={overview} label="academy overview" isEmpty={() => false} emptyTitle="No overview" loading={slow ? <HomeSkeleton /> : false}>
      {data => data.year === null ? <Card className="home-rise [--rise:1] p-5 font-medium">No open academic year</Card> : <>
        <HomeStats data={data} base={base} />
        {(() => {
          // An empty alert card only takes space from the watch list; failed live reads already show their own error.
          const alerts = data.attentionCount + (live.data?.length ?? 0) > 0;
          // With both side cards the column is too tall for one chart: Performance shares it and Concerns takes its row slot.
          const dense = alerts && !!data.watch && !!data.assignments;
          // Alerts and the watch list share eight rows, split 6/2 or 5/3 either way (never 4/4 or 7/1).
          // The watch list takes the larger share unless it has three students or fewer and Alerts needs the rows.
          const alertRows = alerts ? (live.data?.length ?? 0) + data.attention.length : 0;
          const watched = data.watch ? watchLength(data.watch) : 0;
          const watchRows = watched >= 6 || alertRows <= 2 ? 6 : watched >= 4 || alertRows === 3 ? 5 : watched === 3 || alertRows <= 5 ? 3 : 2;
          return <>
            <div className="grid gap-4 xl:grid-cols-3">
              <div className={`home-rise [--rise:5] min-w-0 xl:col-span-2 ${dense ? "grid gap-4 xl:grid-rows-2" : ""}`}>
                {data.attendance && <AttendanceTrend weeks={data.attendance} compact={dense} />}
                {dense && data.assignments && <AssignmentPerformance items={data.assignments} base={base} />}
              </div>
              <div className="home-rise [--rise:6] flex min-w-0 flex-col gap-4">
                {/* When the two charts need more height than the side cards, Alerts stretches to fill the gap. */}
                {alerts && <HomeAlerts data={data} live={live.data ?? null} base={base} limit={data.watch ? 8 - watchRows : undefined} className={dense ? "xl:flex-1" : ""} />}
                {data.watch && <StudentsToWatch students={data.watch} base={base} rows={watchRows} />}
              </div>
            </div>
            {/* auto-fit lets either card take the full row when the other is not reported */}
            <div className="home-rise [--rise:7] grid gap-4 xl:grid-cols-[repeat(auto-fit,minmax(0,1fr))]">
              {dense ? concerns : data.assignments && <AssignmentPerformance items={data.assignments} base={base} />}
              {data.recent && <RecentSessions sessions={data.recent} base={base} />}
            </div>
          </>;
        })()}
      </>}
    </QueryContent>
    </div>
  </main>;
}

/** True once a read has stayed pending past the delay, so fast loads never flash a skeleton. Stays true. */
function useSlow(pending: boolean, delay = 400) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setSlow(true), delay);
    return () => clearTimeout(timer);
  }, [pending, delay]);
  return slow;
}

const rise = (index: number) => ({ "--rise": index }) as CSSProperties;

/** Mirrors the loaded layout: four stats, chart beside two side cards, then the bottom pair. */
function HomeSkeleton() {
  return <div className="flex flex-col gap-(--page-section-gap)" aria-hidden="true">
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[1, 2, 3, 4].map(index => <Skeleton key={index} className="home-rise h-31 rounded-xl" style={rise(index)} />)}
    </div>
    <div className="grid gap-4 xl:grid-cols-3">
      <Skeleton className="home-rise h-96 rounded-xl xl:col-span-2" style={rise(5)} />
      <div className="flex flex-col gap-4">
        <Skeleton className="home-rise h-44 rounded-xl xl:h-auto xl:flex-1" style={rise(6)} />
        <Skeleton className="home-rise h-48 rounded-xl xl:h-auto xl:flex-1" style={rise(6)} />
      </div>
    </div>
    <div className="grid gap-4 xl:grid-cols-2">
      <Skeleton className="home-rise h-72 rounded-xl" style={rise(7)} />
      <Skeleton className="home-rise h-72 rounded-xl" style={rise(7)} />
    </div>
  </div>;
}
