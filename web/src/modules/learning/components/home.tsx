import Link from "@/components/shared/link";
import { useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Note01Icon, School01Icon } from "@hugeicons/core-free-icons";

import { Alert, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { formatAcademyDateTime } from "@/lib/academy-time";
import { rise } from "@/lib/rise";
import { onboardingHref, studentAcademyPath, studentListPath } from "@/lib/routing";
import { useAccountProfile } from "@/modules/account";
import { StudentExamStatus } from "@/modules/exams/student/components/status";

import type { LearningHomeData } from "../server";
import { attendanceRate, resultsAverage } from "../summary";
import { AcademyFilter } from "./academy-filter";
import { RecordsSheet, type RecordsTab } from "./records";
import { ItemRow } from "./section";

const card = "rise-in rounded-xl border bg-transparent shadow-none";

/** The student's overview, laid out like the staff student record: identity, headline figures, then work to do; results and attendance open in a sheet. */
export function LearningHome({ data }: { data: LearningHomeData }) {
  const { scope, academies, resume, due, upcoming, counts, failed, results, attendance } = data;
  const { name, avatarUrl, isLoading } = useAccountProfile();
  const [sheet, setSheet] = useState<{ open: boolean; tab: RecordsTab }>({ open: false, tab: "results" });
  const open = (tab: RecordsTab) => setSheet({ open: true, tab });
  const more = (section: string) => studentListPath(section, scope?.slug);
  const shown = scope ? academies.filter((academy) => academy.slug === scope.slug) : academies;

  if (!academies.length) {
    return (
      <main className="page-shell">
        <Empty className="rounded-xl border border-dashed py-16">
          <EmptyHeader><EmptyTitle>Join an academy</EmptyTitle></EmptyHeader>
          <EmptyContent><Button asChild><Link href={onboardingHref("student", "student")}>Join with an invite link</Link></Button></EmptyContent>
        </Empty>
      </main>
    );
  }

  const rate = attendance && attendanceRate(attendance);
  const average = resultsAverage(results);
  const stats: Stat[] = [
    ...(attendance ? [{ label: "Attendance", value: rate ? `${rate.rate}%` : "—", sub: rate ? `${rate.attended} of ${rate.total} sessions` : "No finalized sessions", onClick: () => open("attendance") }] : []),
    { label: "Results · avg", value: average ? `${average.average}%` : "—", sub: average ? `${average.count} announced` : "No announced results", onClick: () => open("results") },
    { label: "Courses in progress", value: String(counts.resume), sub: "", href: more("courses") },
    { label: "To do", value: String(counts.due), sub: counts.upcoming ? `${counts.upcoming} ${counts.upcoming === 1 ? "exam" : "exams"} coming up` : "No exams coming up", href: more("assignments") },
  ];

  return (
    <main className="page-shell py-[var(--page-padding-x)]">
      {failed.length > 0 && <Alert><AlertTitle>Could not load {failed.join(", ")}.</AlertTitle></Alert>}
      <div className="grid gap-3 xl:grid-cols-2">
        <Card className={`${card} gap-5 p-5 sm:p-6`} style={rise(1)}>
          <header className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar className="size-12">
                {avatarUrl && <AvatarImage src={avatarUrl} alt="" />}
                <AvatarFallback className="text-lg">{name?.slice(0, 1).toUpperCase() || "E"}</AvatarFallback>
              </Avatar>
              {isLoading
                ? <Skeleton className="h-7 w-48" />
                : <h1 dir="auto" className="min-w-0 break-words font-heading text-2xl leading-none font-semibold tracking-tight">{name ?? "Home"}</h1>}
            </div>
            <AcademyFilter academies={academies} value={scope?.slug} />
          </header>
          <div className="mt-auto grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
            <Fact icon={School01Icon} label={shown.length === 1 ? "Academy" : "Academies"}>
              <span dir="auto">{shown.map((academy) => academy.name).join(", ")}</span>
              {shown.some((academy) => academy.access !== "active") && <Badge variant="outline" className="ms-2">Limited access</Badge>}
            </Fact>
            <Fact icon={Note01Icon} label="Exams coming up">{counts.upcoming}</Fact>
          </div>
        </Card>
        <div className="grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-2">
          {stats.map((stat, index) => (
            <Card key={stat.label} className={`${card} gap-0 p-0 ${stats.length % 2 && index === 0 ? "sm:col-span-2" : ""}`} style={rise(index + 2)}>
              <StatCard stat={stat} />
            </Card>
          ))}
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="rise-in [--rise:6] flex min-w-0 flex-col gap-4 xl:col-span-2">
          <Block title="To do" href={more("assignments")} empty="Nothing due">
            {due.map((item) => (
              <ItemRow key={item.id} href={studentAcademyPath(item.academy.slug, `assignments/${item.id}`)} title={item.title} badge={<Badge variant={item.status.tone}>{item.status.label}</Badge>}
                meta={<><span>{item.academy.name}</span>{item.dueAt && <span>Due <time dateTime={item.dueAt}>{formatAcademyDateTime(item.dueAt)}</time></span>}</>} />
            ))}
          </Block>
          <Block title="Exams" href={more("exams")} empty="No exams coming up">
            {upcoming.map((item) => (
              <ItemRow key={item.examId} href={studentAcademyPath(item.academy.slug, `exams/${item.examId}`)} title={item.title} badge={<StudentExamStatus action={item.action} />}
                meta={<><span>{item.academy.name}</span>{item.opensAt && <span>Opens <time dateTime={item.opensAt}>{formatAcademyDateTime(item.opensAt)}</time></span>}</>} />
            ))}
          </Block>
        </div>
        <div className="rise-in [--rise:7] flex min-w-0 flex-col gap-4">
          <Block title="Continue learning" href={more("courses")} empty="No courses in progress">
            {resume.map((item) => (
              <ItemRow key={item.id} href={studentAcademyPath(item.academy.slug, `units/${item.id}`)} title={item.title}
                meta={<><span>{item.academy.name}</span><span className="tabular-nums">{item.completed} of {item.total} completed</span></>} />
            ))}
          </Block>
        </div>
      </div>

      <RecordsSheet results={results} attendance={attendance} tab={sheet.tab} open={sheet.open}
        onTabChange={(tab) => setSheet({ open: true, tab })} onOpenChange={(next) => setSheet((value) => ({ ...value, open: next }))} />
    </main>
  );
}

type Stat = { label: string; value: string; sub: string; href?: string; onClick?: () => void };

function StatCard({ stat }: { stat: Stat }) {
  const className = "group flex flex-1 flex-col gap-1.5 rounded-xl px-5 pt-4 pb-5 text-left outline-none transition-colors hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring";
  const body = (
    <>
      <span className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        {stat.label}
        <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
      </span>
      <span className="font-heading text-3xl font-semibold tabular-nums tracking-tight">{stat.value}</span>
      <span className="text-xs text-muted-foreground tabular-nums">{stat.sub}</span>
    </>
  );
  return stat.href ? <Link href={stat.href} className={className}>{body}</Link> : <button type="button" onClick={stat.onClick} className={className}>{body}</button>;
}

function Fact({ icon, label, children }: { icon: typeof School01Icon; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
        <HugeiconsIcon icon={icon} size={18} strokeWidth={1.5} aria-hidden="true" />
      </span>
      <dl className="min-w-0 flex-1 space-y-0.5">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="min-w-0 break-words text-sm font-medium tabular-nums">{children}</dd>
      </dl>
    </div>
  );
}

function Block({ title, href, empty, children }: { title: string; href: string; empty: string; children: ReactNode[] }) {
  return (
    <Card className="gap-0 rounded-xl border bg-transparent py-0 shadow-none">
      <div className="flex items-center justify-between gap-2 border-b px-5 py-3">
        <h2 className="font-heading text-base font-medium">{title}</h2>
        <Button variant="ghost" size="sm" asChild><Link href={href}>View all</Link></Button>
      </div>
      {children.length
        ? <ul className="flex flex-col gap-2 p-4">{children}</ul>
        : <p className="px-5 py-6 text-sm text-muted-foreground">{empty}</p>}
    </Card>
  );
}
