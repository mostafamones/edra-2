import Link from "@/components/shared/link";
import { useEffect, useMemo, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Calendar03Icon, CheckListIcon, PlayIcon } from "@hugeicons/core-free-icons";

import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { HeaderActions } from "@/components/shared/header-actions";
import { AttendanceCard } from "@/components/shared/student-overview/attendance-card";
import { ResultsCard } from "@/components/shared/student-overview/results-card";
import { TrendCards, signed, trendTone, type TrendStat } from "@/components/shared/student-overview/trend-cards";
import { assessmentTrend, attendanceWindowRate, weeklyAttendanceTrend } from "@/components/shared/student-overview/trends";
import { usePathname, useRouter, useSearchParams } from "@/lib/navigation";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import { onboardingHref, studentAcademyPath, studentListPath } from "@/lib/routing";
import { useAccountProfile } from "@/modules/account";
import { studentAttendanceSummary } from "@/modules/attendance";

import type { LearningHomeData } from "../server";
import { AcademyFilter } from "./academy-filter";
import { ContinueCard } from "./continue";
import { ContinueHero } from "./continue-hero";
import { RecordsSheet, type RecordsTab } from "./records";
import { TodoCard } from "./todo";

const TODAY = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, weekday: "long", day: "numeric", month: "long" });

/**
 * The student's overview, laid out like the staff student record without its identity card. Every academy is loaded
 * once and the header filter narrows in the browser, so switching academies never refetches or shows a loading state.
 */
export function LearningHome({ data }: { data: LearningHomeData }) {
  const router = useRouter();
  const { name } = useAccountProfile();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const known = (slug: string | null | undefined) => (slug && data.academies.some((academy) => academy.slug === slug) ? slug : undefined);
  const url = searchParams.get("academy") ?? undefined;
  // The choice applies at once; the URL follows so refresh and shared links keep it. A URL change from elsewhere (Back, a link) wins.
  const [slug, setSlug] = useState(() => known(url));
  const [lastUrl, setLastUrl] = useState(url);
  if (url !== lastUrl) { setLastUrl(url); setSlug(known(url)); }
  const choose = (next: string | undefined) => {
    setSlug(next);
    const params = new URLSearchParams(searchParams);
    if (next) params.set("academy", next); else params.delete("academy");
    router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false });
  };
  const unknown = Boolean(url) && !known(url);
  useEffect(() => {
    if (!unknown) return;
    const params = new URLSearchParams(searchParams);
    params.delete("academy");
    router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false });
  }, [unknown, searchParams, pathname, router]);

  const [sheet, setSheet] = useState<{ open: boolean; tab: RecordsTab }>({ open: false, tab: "todo" });
  const open = (tab: RecordsTab) => setSheet({ open: true, tab });
  const view = useMemo(() => narrow(data, slug), [data, slug]);

  if (!data.academies.length) {
    return (
      <main className="page-shell">
        <Empty className="rounded-xl border border-dashed py-16">
          <EmptyHeader><EmptyTitle>Join an academy</EmptyTitle></EmptyHeader>
          <EmptyContent><Button asChild><Link href={onboardingHref("student", "student")}>Join with an invite link</Link></Button></EmptyContent>
        </Empty>
      </main>
    );
  }

  return (
    <main className="page-shell max-w-none flex-1 py-[var(--page-padding-x)] pb-[calc(var(--page-padding-x)-2px)] flex flex-col gap-4" aria-label="Home">
      <HeaderActions><AcademyFilter academies={data.academies} value={slug} onChange={choose} /></HeaderActions>
      <header className="rise-in flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{TODAY.format(new Date())}</p>
          <h1 dir="auto" className="font-heading text-2xl font-semibold tracking-tight">Welcome back{name ? `, ${name.split(/\s+/)[0]}` : ""}</h1>
        </div>
        <nav aria-label="Quick actions" className="flex flex-wrap gap-2">
          {view.inProgress[0] && (
            <Button asChild size="sm">
              <Link href={studentAcademyPath(view.inProgress[0].academy.slug, `lessons/${view.inProgress[0].id}`)} crumb={view.inProgress[0].title}><HugeiconsIcon icon={PlayIcon} strokeWidth={1.5} aria-hidden="true" />Watch next</Link>
            </Button>
          )}
          <Button size="sm" variant={view.inProgress[0] ? "outline" : "default"} onClick={() => open("todo")}>
            <HugeiconsIcon icon={CheckListIcon} strokeWidth={1.5} aria-hidden="true" />View to do
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={studentListPath("calendar", slug)}><HugeiconsIcon icon={Calendar03Icon} strokeWidth={1.5} aria-hidden="true" />Open calendar</Link>
          </Button>
        </nav>
      </header>
      {view.failed.length > 0 && <Alert><AlertTitle>Could not load {view.failed.join(", ")}.</AlertTitle></Alert>}
      <div className="grid gap-4 xl:grid-cols-[3fr_2fr]">
        <div className="rise-in [--rise:5]"><ContinueHero course={view.inProgress[0]} artwork={view.courses[0]?.artwork} href={studentListPath("lessons", slug)} /></div>
        <div className="rise-in [--rise:6]"><TodoCard due={view.due} upcoming={view.upcoming} onOpen={() => open("todo")} /></div>
      </div>
      <TrendCards row stats={trendStats(view, open, studentListPath("lessons", slug))} />
      <div className="grid gap-4 xl:flex-1 xl:grid-cols-[4fr_1fr]">
        <div className="rise-in [--rise:6] flex min-w-0 flex-col gap-4">
          {view.inPerson && <AttendanceCard rows={view.attendanceRows} onViewAll={() => open("attendance")} />}
          <ResultsCard
            items={view.resultItems}
            total={view.resultItems.length}
            href={(_, id) => view.resultHref.get(id) ?? null}
            onViewAll={() => open("results")}
            className="xl:max-h-[38rem]"
            footer={view.awaiting.length > 0 && (
              <ul className="mt-4 divide-y border-t">
                {view.awaiting.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-3 pt-3.5 not-last:pb-3.5">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <h3 dir="auto" className="break-words font-sans text-sm font-semibold">{item.title}</h3>
                      <p dir="auto" className="text-xs text-muted-foreground">Assignment · {item.academy.name}</p>
                    </div>
                    <Badge variant="secondary">Awaiting result</Badge>
                    <Button asChild variant="ghost" size="sm">
                      <Link aria-label={`Open: ${item.title}`} crumb={item.title} href={studentAcademyPath(item.academy.slug, `assignments/${item.id}`)}>
                        Open
                        <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} aria-hidden="true" />
                      </Link>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          />
        </div>
        {/* A size container like the staff record: the rail takes the left column's height, and To do scrolls inside it. */}
        <div className="rise-in [--rise:7] flex min-w-0 flex-col gap-4">
          <ContinueCard courses={view.inProgress} href={studentListPath("lessons", slug)} />
        </div>
      </div>
      <RecordsSheet todo={{ due: view.due, upcoming: view.upcoming }} results={view.resultGroups} attendance={view.attendanceGroups} tab={sheet.tab} open={sheet.open}
        onTabChange={(tab) => setSheet({ open: true, tab })} onOpenChange={(next) => setSheet((value) => ({ ...value, open: next }))} />
    </main>
  );
}

/** Everything Home shows for one academy, or for all of them without `slug`. */
export function narrow(data: LearningHomeData, slug: string | undefined) {
  const inView = (item: { academy: { slug: string } }) => !slug || item.academy.slug === slug;
  const academies = data.academies.filter((academy) => !slug || academy.slug === slug);
  const inPerson = academies.filter((academy) => academy.participationType === "in_person");
  const results = data.results.filter(inView);
  const attendance = data.attendance.filter(inView);
  const courses = data.courses.filter(inView);
  return {
    inPerson: inPerson.length > 0,
    failed: data.failed.filter((academy) => !slug || academy.slug === slug).map((academy) => academy.name),
    resultItems: results.map((item) => ({ id: item.id, title: item.title, kind: item.kind, publication: { total: item.total, max_score: item.maxScore, published_at: item.publishedAt }, academy: item.academy.name })),
    resultHref: new Map(results.map((item) => [item.id, item.href])),
    attendanceRows: attendance.map((item) => ({ session_id: item.sessionId, session_started_at: item.startedAt, status: item.status, mandatory: item.mandatory, academy: item.academy.name })),
    courses,
    inProgress: courses.filter((course) => course.started && course.total > 0 && course.completed < course.total),
    due: data.due.filter(inView),
    upcoming: data.upcoming.filter(inView),
    awaiting: data.awaiting.filter(inView).slice(0, 3),
    resultGroups: academies.map((academy) => ({
      academy: { id: academy.slug, name: academy.name },
      items: data.unread.results.includes(academy.slug) ? null : results.filter((item) => item.academy.slug === academy.slug),
    })),
    attendanceGroups: inPerson.length ? inPerson.map((academy) => ({
      academy: { id: academy.slug, name: academy.name },
      items: data.unread.attendance.includes(academy.slug) ? null : attendance.filter((item) => item.academy.slug === academy.slug),
    })) : null,
  };
}

/** The staff record's headline figures from the student's own records. */
function trendStats(view: ReturnType<typeof narrow>, open: (tab: RecordsTab) => void, coursesHref: string): TrendStat[] {
  const stats: TrendStat[] = [];
  if (view.inPerson) {
    const summary = studentAttendanceSummary(view.attendanceRows);
    const weeks = weeklyAttendanceTrend(view.attendanceRows);
    const last4 = attendanceWindowRate(weeks.slice(-4));
    const prior4 = attendanceWindowRate(weeks.slice(-8, -4));
    const counted = summary.present + summary.late + summary.absent;
    const rate = last4 ?? (summary.rate === null ? null : Math.round(summary.rate));
    const delta = last4 !== null && prior4 !== null ? last4 - prior4 : null;
    stats.push({
      label: last4 !== null ? "Attendance · 4 weeks" : "Mandatory attendance",
      value: rate === null ? "—" : `${rate}%`,
      delta: delta !== null ? `${signed(delta)} pts` : null,
      sub: delta !== null ? "vs prior 4 weeks" : counted > 0 ? `${summary.present + summary.late} of ${counted} sessions` : "No finalized sessions",
      tone: delta !== null ? trendTone(delta) : "flat",
      spark: weeks.length ? weeks.slice(-12).map((week) => week.rate) : null,
      href: null,
      onClick: () => open("attendance"),
    });
  }

  const assessmentSummary = assessmentTrend(view.resultItems, "all");
  const resultDelta = assessmentSummary.delta;
  stats.push({
    label: assessmentSummary.average !== null ? "Assessments · avg" : "Assessments",
    value: assessmentSummary.average === null ? "—" : `${assessmentSummary.average}%`,
    delta: resultDelta !== null ? `${signed(resultDelta)} pts` : null,
    sub: assessmentSummary.latest ? (resultDelta !== null ? "latest vs previous" : `${assessmentSummary.points.length} announced`) : view.awaiting.length ? `${view.awaiting.length} awaiting result` : "No announced results",
    tone: resultDelta !== null ? trendTone(resultDelta) : "flat",
    spark: assessmentSummary.points.length ? assessmentSummary.points.map((point) => Math.round(point.percent)) : null,
    href: null,
    onClick: () => open("results"),
  });

  const courses = view.courses.filter((course) => course.total > 0);
  const completed = courses.filter((course) => course.completed === course.total).length;
  const started = courses.filter((course) => course.started).length;
  const spark = courses.length ? courses.map((course) => Math.round((course.completed / course.total) * 100)) : null;
  stats.push({
    label: "Courses completed",
    value: `${completed} / ${courses.length}`,
    delta: courses.length ? `${Math.round((completed / courses.length) * 100)}%` : null,
    sub: courses.length ? `${started} started` : "No courses yet",
    tone: "flat",
    spark,
    href: coursesHref,
  });

  const items = courses.reduce((sum, course) => ({ completed: sum.completed + course.completed, total: sum.total + course.total }), { completed: 0, total: 0 });
  stats.push({
    label: "Lessons completed",
    value: `${items.completed} / ${items.total}`,
    delta: items.total ? `${Math.round((items.completed / items.total) * 100)}%` : null,
    sub: items.total ? `across ${courses.length} ${courses.length === 1 ? "course" : "courses"}` : "No lessons yet",
    tone: "flat",
    spark,
    href: coursesHref,
  });
  return stats;
}
