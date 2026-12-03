import Link from "@/components/shared/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Call02Icon, Cancel01Icon, Mortarboard01Icon, Search01Icon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  FloatingSheet,
  FloatingSheetClose,
  FloatingSheetContent,
  FloatingSheetFooter,
  FloatingSheetHeader,
  FloatingSheetTitle,
} from "@/components/ui/floating-sheet";
import { QueryContent } from "@/components/shared/query-content";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { Card } from "@/components/ui/card";
import { rise } from "@/lib/rise";
import type { AcademyEntry } from "@/modules/academies";
import { loadStructure, structureQueryKey } from "@/modules/groups";
import { formatPhone } from "../validation";
import type { StudentRecord } from "../types";
import { StandingBadge } from "./standing-badge";
import { StudentRecordLabels } from "./record-labels";
import { fetchStudentRecord, studentRecordQueryKey } from "../queries";
import { studentAssessmentOptions, studentAttendanceOptions, studentLearningOptions, studentPlacement, type StudentAssessmentData } from "../overview";
import { KIND_LABELS, PATHS, TYPE_ICONS, WORK_LABELS } from "./assessments";
import { StudentUnitItem } from "./unit";
import { StudentStats } from "./stats";
import { StudentAttention } from "./attention";

export type ProgressTab = "overview" | "assessments" | "units";

const TABS: ProgressTab[] = ["overview", "assessments", "units"];
const TAB_LABELS: Record<ProgressTab, string> = { overview: "Overview", assessments: "Assessments", units: "Units" };

const PAGE = 24;
const STATUSES = { all: "All", active: "Available", expired: "Expired", locked: "Locked", revoked: "Revoked" } as const;
type Status = keyof typeof STATUSES;

/** A student's overview, full assessment records and unit progress in one floating sheet, with line tabs as its title like the assessment quick edit sheet. Loads its own data (sharing the record page's cache), so it can open from anywhere. */
export function StudentSheet({
  academy,
  recordId,
  base,
  tab,
  onTabChange,
  open,
  onOpenChange,
  onRestoreAccess,
  recordLink = false,
}: {
  academy: AcademyEntry;
  recordId: string;
  base: string;
  tab: ProgressTab;
  onTabChange: (tab: ProgressTab) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRestoreAccess?: () => void;
  /** Shows the student's name linking to their record, for sheets opened away from it. */
  recordLink?: boolean;
}) {
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Status>("all");
  const academyId = academy.id;
  const reset = () => { setPage(0); setSearch(""); setStatus("all"); };
  // On the record page its own queries keep this data fresh: stay subscribed without refetching, so opening the sheet costs no request.
  const refetchOnMount = recordLink;
  const active = open || !recordLink;
  const record = useQuery({ queryKey: studentRecordQueryKey(academyId, recordId), queryFn: ({ signal }) => fetchStudentRecord(academyId, recordId, signal), enabled: active, refetchOnMount });
  const student = record.data;
  const physical = student?.participationType === "in_person";
  const learning = useQuery({ ...studentLearningOptions(academyId, recordId, 0, student ? studentPlacement(student) : ""), enabled: active && Boolean(student), refetchOnMount });
  const attendance = useQuery({ ...studentAttendanceOptions(academyId, student?.academicYearId ?? "", recordId), enabled: active && physical, refetchOnMount });
  const assessments = useQuery({ ...studentAssessmentOptions(academyId, recordId), enabled: active && Boolean(student), refetchOnMount });
  const structure = useQuery({ queryKey: structureQueryKey(academyId), queryFn: () => loadStructure(academyId), enabled: active, refetchOnMount });
  // Hold the overview until every section has its first data, so the cards rise in together instead of landing one by one.
  const overviewReady = Boolean(student) && !learning.isPending && !assessments.isPending && !(physical && attendance.isPending) && !structure.isPending;
  const recordHref = `${base}/students/${recordId}`;
  // Tabs slide in from the side they sit on relative to the previous tab.
  const [fromRight, setFromRight] = useState(true);
  const changeTab = (value: ProgressTab) => { setFromRight(TABS.indexOf(value) > TABS.indexOf(tab)); onTabChange(value); reset(); };
  const slide = fromRight ? "data-[state=active]:slide-in-from-right-8" : "data-[state=active]:slide-in-from-left-8";
  const assessmentPage = useQuery({ ...studentAssessmentOptions(academyId, recordId, page || 1), enabled: open && tab === "assessments" && page > 0 });
  const learningPage = useQuery({ ...studentLearningOptions(academyId, recordId, page || 1, student ? studentPlacement(student) : ""), enabled: open && tab === "units" && page > 0 });
  const total = tab === "overview" ? undefined : tab === "assessments" ? assessments.data?.total : learning.data?.total;
  const currentTotal = tab === "overview" ? 0 : (tab === "assessments" ? (page > 0 ? assessmentPage : assessments) : (page > 0 ? learningPage : learning)).data?.total ?? 0;
  const fetching = tab === "assessments" ? assessmentPage.isFetching : learningPage.isFetching;
  const term = search.trim().toLocaleLowerCase();
  const noun = tab === "assessments" ? "records" : "units";

  return (
    <FloatingSheet open={open} onOpenChange={next => { onOpenChange(next); if (!next) reset(); }}>
      <FloatingSheetContent className="w-xl gap-0" showCloseButton={false} aria-describedby={undefined}>
        <Tabs value={tab} onValueChange={value => changeTab(value as ProgressTab)} className="min-h-0 flex-1 gap-0">
          {/* The tabs are the visible title; the dialog keeps a name for assistive technology. */}
          <FloatingSheetHeader className="shrink-0 flex-row items-center justify-between gap-3 border-b px-6 pt-3 pb-0">
            <FloatingSheetTitle className="sr-only">Student progress</FloatingSheetTitle>
            <TabsList variant="line" className="h-auto gap-5 p-0">
              {TABS.map(value => {
                const count = value === "overview" ? undefined : (value === "assessments" ? assessments : learning).data?.total;
                return (
                  <TabsTrigger key={value} value={value} className="h-auto flex-none gap-2 rounded-none px-0 pt-1 pb-3 text-base font-semibold group-data-horizontal/tabs:after:bottom-[-1px]">
                    {TAB_LABELS[value]}
                    {count !== undefined && <Badge variant="secondary" className="tabular-nums">{count}</Badge>}
                  </TabsTrigger>
                );
              })}
            </TabsList>
            <FloatingSheetClose asChild>
              <Button type="button" variant="ghost" size="icon-sm" className="mb-2" aria-label="Close">
                <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" />
              </Button>
            </FloatingSheetClose>
          </FloatingSheetHeader>
          {!!total && (
            <div className="shrink-0 px-6 pt-4 pb-1">
              <div className="relative">
                <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.5} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label={tab === "assessments" ? (total > PAGE ? "Search loaded assessment records" : "Search assessment records") : (total > PAGE ? "Search loaded units" : "Search units")}
                  placeholder={`Search ${total > PAGE ? "loaded " : ""}${noun}`}
                  className="pl-9"
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                />
              </div>
            </div>
          )}
          {/* The sheet shares the cards' background, so outline them. */}
          <TabsContent value="overview" className={`min-h-0 flex-1 space-y-4 [&_[data-slot=card]]:ring-1 overflow-y-auto px-6 pt-4 pb-5 duration-200 ease-out data-[state=active]:animate-in data-[state=active]:fade-in-0 ${slide}`}>
            <QueryContent query={record} label="student" isEmpty={() => false} emptyTitle="No student" loading={<OverviewSkeleton />}>
              {student => !overviewReady ? <OverviewSkeleton /> : (
                <>
                  <StudentMiniCard academy={academy} student={student} level={structure.data?.levelNames[student.levelId] ?? "Level unavailable"} recordHref={recordLink ? recordHref : undefined} />
                  <StudentStats physical={physical} attendance={attendance} learning={learning} assessments={assessments} onOpen={changeTab} recordHref={recordHref} />
                  <div className="rise-in" style={rise(6)}>
                  <StudentAttention student={student} physical={physical} attendance={attendance} learning={learning} assessments={assessments} base={base} onRestoreAccess={onRestoreAccess} full />
                  </div>
                </>
              )}
            </QueryContent>
          </TabsContent>
          <TabsContent value="assessments" className={`min-h-0 flex-1 overflow-y-auto px-6 pt-3 pb-5 duration-200 ease-out data-[state=active]:animate-in data-[state=active]:fade-in-0 ${slide}`}>
              <QueryContent query={page > 0 ? assessmentPage : assessments} label="assessment records" isEmpty={data => !data.total} emptyTitle="No assessment records">
                {data => {
                  const shown = term ? data.items.filter(item => item.title.toLocaleLowerCase().includes(term)) : data.items;
                  return shown.length ? (
                    <TooltipProvider delayDuration={400}>
                      <ul className="space-y-3">
                        {shown.map(item => <AssessmentRecord key={`${item.kind}:${item.id}`} item={item} base={base} />)}
                      </ul>
                    </TooltipProvider>
                  ) : <NoMatches label="No matching records" action="Clear search" onClear={() => setSearch("")} />;
                }}
              </QueryContent>
          </TabsContent>
          <TabsContent value="units" className={`min-h-0 flex-1 overflow-y-auto px-6 pt-3 pb-5 duration-200 ease-out data-[state=active]:animate-in data-[state=active]:fade-in-0 ${slide}`}>
              <QueryContent query={page > 0 ? learningPage : learning} label="student units" isEmpty={data => !data.total} emptyTitle="No published units for this placement">
                {data => {
                  const count = (value: Status) => (value === "all" ? data.units.length : data.units.filter(unit => unit.access.status === value).length);
                  const units = data.units.filter(unit => (status === "all" || unit.access.status === status) && unit.title.toLocaleLowerCase().includes(term));
                  return (
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-1" role="group" aria-label="Unit access filters">
                        {(Object.keys(STATUSES) as Status[]).filter(value => value !== "revoked" || status === "revoked" || count("revoked") > 0).map(value => (
                          <Button key={value} size="sm" variant={status === value ? "secondary" : "outline"} aria-pressed={status === value} className="h-8 gap-1 rounded-full px-2.5 text-xs" onClick={() => setStatus(value)}>
                            {STATUSES[value]}
                            <span className="tabular-nums text-muted-foreground">{count(value)}</span>
                          </Button>
                        ))}
                      </div>
                      {units.length ? (
                        <ul className="space-y-3">
                          {units.map(unit => <li key={unit.id} className="min-w-0"><StudentUnitItem unit={unit} academyId={academyId} base={base} /></li>)}
                        </ul>
                      ) : <NoMatches label="No matching units" action="Clear filters" onClear={() => { setSearch(""); setStatus("all"); }} />}
                    </div>
                  );
                }}
              </QueryContent>
          </TabsContent>
          {currentTotal > PAGE && (
            <FloatingSheetFooter className="shrink-0 flex-row items-center justify-between border-t px-6 py-3.5">
              <span className="text-xs text-muted-foreground tabular-nums">
                {page * PAGE + 1}–{Math.min((page + 1) * PAGE, currentTotal)} of {currentTotal}
              </span>
              <nav aria-label={tab === "assessments" ? "Student assessment pages" : "Student unit pages"} className="flex gap-2">
                <Button size="sm" variant="outline" disabled={!page || fetching} onClick={() => { setPage(value => value - 1); setSearch(""); setStatus("all"); }}>Previous</Button>
                <Button size="sm" variant="outline" disabled={(page + 1) * PAGE >= currentTotal || fetching} onClick={() => { setPage(value => value + 1); setSearch(""); setStatus("all"); }}>Next</Button>
              </nav>
            </FloatingSheetFooter>
          )}
        </Tabs>
      </FloatingSheetContent>
    </FloatingSheet>
  );
}

/** Who the overview is about: name, standing, labels, student phone and level. */
function StudentMiniCard({ academy, student, level, recordHref }: { academy: AcademyEntry; student: StudentRecord; level: string; recordHref?: string }) {
  return (
    <Card className="rise-in gap-2.5 rounded-xl p-4 shadow-none" style={rise(1)}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h3 dir="auto" className="min-w-0 truncate font-heading text-lg leading-tight font-semibold">{student.fullName}</h3>
          {/* Standing and labels sit together at the labels button's height. */}
          <div className="flex shrink-0 items-center gap-1">
            {student.standing && <StandingBadge standing={student.standing} className="h-6" />}
            <StudentRecordLabels academy={academy} recordId={student.id} labelIds={student.labelIds} compact />
          </div>
        </div>
        {recordHref && (
          <Button asChild variant="outline" size="xs" className="shrink-0">
            <Link href={recordHref}>
              Open record
              <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} data-icon="inline-end" aria-hidden="true" />
            </Link>
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <a dir="ltr" href={`tel:${student.studentPhone}`} className="inline-flex items-center gap-1.5 rounded tabular-nums hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Call student: ${formatPhone(student.studentPhone)}`}>
          <HugeiconsIcon icon={Call02Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
          {formatPhone(student.studentPhone)}
        </a>
        <span className="inline-flex items-center gap-1.5">
          <HugeiconsIcon icon={Mortarboard01Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
          <span dir="auto">{level}</span>
        </span>
      </div>
    </Card>
  );
}

function OverviewSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <Skeleton className="h-28 rounded-xl" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {[0, 1, 2, 3].map(index => <Skeleton key={index} className="h-28 rounded-xl" />)}
      </div>
      <Skeleton className="h-48 rounded-xl" />
    </div>
  );
}

function NoMatches({ label, action, onClear }: { label: string; action: string; onClear: () => void }) {
  return (
    <Empty className="min-h-40 rounded-lg border border-dashed py-8">
      <EmptyHeader><EmptyTitle className="text-sm font-medium">{label}</EmptyTitle></EmptyHeader>
      <EmptyContent><Button variant="outline" size="sm" onClick={onClear}>{action}</Button></EmptyContent>
    </Empty>
  );
}

function AssessmentRecord({ item, base }: { item: StudentAssessmentData["items"][number]; base: string }) {
  return (
    <li className="space-y-3 rounded-xl border bg-muted/20 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="flex size-8 shrink-0 cursor-default items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <HugeiconsIcon icon={TYPE_ICONS[item.kind]} strokeWidth={1.5} className="size-4" aria-hidden="true" />
                <span className="sr-only">{KIND_LABELS[item.kind]}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent>{KIND_LABELS[item.kind]}</TooltipContent>
          </Tooltip>
          <Link dir="auto" className="min-w-0 break-words rounded text-sm font-semibold hover:underline focus-visible:ring-2 focus-visible:ring-ring" href={`${base}/${PATHS[item.kind]}/${item.id}`}>
            {item.title}
          </Link>
        </div>
        <Badge variant="secondary" className="shrink-0">{item.work ? WORK_LABELS[item.work] ?? item.work.replaceAll("_", " ") : "No work recorded"}</Badge>
      </div>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted-foreground">Private marking</dt>
          <dd className="mt-1 tabular-nums">
            {item.score === null ? "Not marked" : `${item.score}${item.maximum ? ` / ${item.maximum}` : ""}${item.complete ? "" : " · Incomplete"}`}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Announced result</dt>
          <dd className="mt-1 tabular-nums">
            {item.publication ? `${item.publication.total}${item.publication.max_score ? ` / ${item.publication.max_score}` : ""}` : "Not announced"}
          </dd>
        </div>
      </dl>
      {item.publicationState === "pending_correction" && (
        <p className="rounded-lg bg-muted px-3 py-2 text-xs">Private changes differ from the announced result.</p>
      )}
    </li>
  );
}
