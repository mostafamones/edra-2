import { AcademicNotes, AddNote } from "@/modules/notes";
import Link from "@/components/shared/link";
import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Search01Icon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { FloatingSheetFooter } from "@/components/ui/floating-sheet";
import { TabbedSheet, TabbedSheetPanel } from "@/components/shared/tabbed-sheet";
import { useSheetLink } from "@/components/shared/sheet-stack";
import { QueryContent } from "@/components/shared/query-content";
import { Skeleton } from "@/components/ui/skeleton";
import { rise } from "@/lib/rise";
import type { AcademyEntry } from "@/modules/academies";
import { loadStructure, structureQueryKey } from "@/modules/groups";
import { StudentCard } from "./student-card";
import { fetchStudentRecord, studentRecordQueryKey } from "../queries";
import { studentAssessmentOptions, studentAttendanceOptions, studentLearningOptions, studentPlacement, type StudentAssessmentData } from "../overview";
import { KIND_LABELS, PATHS, TYPE_ICONS, WORK_LABELS } from "./assessments";
import { lessonNodeState, StudentLessonItem } from "./lesson";
import { ProgressEvents } from "./progress-events";
import { progressOutcome, studentProgressOptions, type ProgressLesson } from "../progress";
import { StudentStats } from "./stats";
import { StudentAttention } from "./attention";

export type StudentSheetTab = "overview" | "assessments" | "progress";

const TABS: StudentSheetTab[] = ["overview", "assessments", "progress"];
const TAB_LABELS: Record<StudentSheetTab, string> = { overview: "Overview", assessments: "Assessments", progress: "Progress" };

const PAGE = 24;

/** A student's compact sheet: overview, full assessment records and lesson-by-lesson Progress. Loads its own data (sharing the record page's cache), so it can open from anywhere. */
export function StudentSheet({
  academy,
  recordId,
  base,
  tab,
  onTabChange,
  open,
  onOpenChange,
  onRestoreAccess,
  opener,
  recordLink = false,
}: {
  academy: AcademyEntry;
  recordId: string;
  base: string;
  tab: StudentSheetTab;
  onTabChange: (tab: StudentSheetTab) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRestoreAccess?: () => void;
  /** Shows the student's name linking to their record, for sheets opened away from it. */
  recordLink?: boolean;
  opener?: HTMLElement | null;
}) {
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [remoteSearch, setRemoteSearch] = useState("");
  const academyId = academy.id;
  const reset = () => { setPage(0); setSearch(""); setRemoteSearch(""); };
  // Progress searches every lesson on the server; debounce the request, not the input.
  useEffect(() => {
    if (tab !== "progress") return;
    const value = search.trim();
    const timer = setTimeout(() => { if (value !== remoteSearch) { setRemoteSearch(value); setPage(0); } }, 250);
    return () => clearTimeout(timer);
  }, [tab, search, remoteSearch]);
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
  const changeTab = (value: StudentSheetTab) => { onTabChange(value); reset(); };
  const assessmentPage = useQuery({ ...studentAssessmentOptions(academyId, recordId, page || 1), enabled: open && tab === "assessments" && page > 0 });
  const placement = student ? studentPlacement(student) : "";
  const progress = useQuery({ ...studentProgressOptions(academyId, recordId, placement), enabled: open && Boolean(student) });
  const searchedProgress = Boolean(page > 0 || remoteSearch);
  const progressPage = useQuery({ ...studentProgressOptions(academyId, recordId, placement, page, remoteSearch), enabled: open && tab === "progress" && searchedProgress, placeholderData: keepPreviousData });
  const currentProgress = searchedProgress ? progressPage : progress;
  const total = tab === "overview" ? undefined : tab === "assessments" ? assessments.data?.total : progress.data?.total;
  const currentTotal = tab === "overview" ? 0 : (tab === "assessments" ? (page > 0 ? assessmentPage : assessments) : currentProgress).data?.total ?? 0;
  const fetching = tab === "assessments" ? assessmentPage.isFetching : progressPage.isFetching;
  const term = search.trim().toLocaleLowerCase();
  const noun = tab === "assessments" ? "records" : "lessons";

  const tabs = TABS.map(value => ({ value, label: TAB_LABELS[value], count: value === "overview" ? undefined : (value === "assessments" ? assessments : progress).data?.total }));

  return (
    <TabbedSheet opener={opener} title={student?.fullName ?? "Student"} tabs={tabs} tab={tab} onTabChange={changeTab} open={open} onOpenChange={next => { onOpenChange(next); if (!next) reset(); }}>
          {!!total && (
            <div className="shrink-0 px-6 pt-4 pb-1">
              <div className="relative">
                <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.5} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label={tab === "assessments" ? (total > PAGE ? "Search loaded assessment records" : "Search assessment records") : "Search lessons"}
                  placeholder={`Search ${tab === "assessments" && total > PAGE ? "loaded " : ""}${noun}`}
                  className="pl-9"
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                />
              </div>
            </div>
          )}
          <TabbedSheetPanel value="overview" className="space-y-4">
            <QueryContent query={record} label="student" isEmpty={() => false} emptyTitle="No student" loading={<OverviewSkeleton />}>
              {student => !overviewReady ? <OverviewSkeleton /> : (
                <>
                  <StudentCard variant="border" className="rise-in" style={rise(1)} academy={academy} student={student} level={structure.data?.levelNames[student.levelId] ?? "Level unavailable"} recordHref={recordLink ? recordHref : undefined} actions={<AcademicNotes variant="popover" compact source={{ kind: "student", academyId: academy.id, id: recordId }} addTarget={student.archivedAt ? undefined : { studentId: recordId }} />} />
                  <StudentStats physical={physical} attendance={attendance} learning={learning} assessments={assessments} onOpen={changeTab} recordHref={recordHref} variant="border" />
                  <div className="rise-in" style={rise(6)}>
                  <StudentAttention student={student} physical={physical} attendance={attendance} learning={learning} assessments={assessments} base={base} onRestoreAccess={onRestoreAccess} full variant="border" />
                  </div>
                </>
              )}
            </QueryContent>
          </TabbedSheetPanel>
          <TabbedSheetPanel value="assessments" className="pt-3">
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
          </TabbedSheetPanel>
          <TabbedSheetPanel value="progress" className="pt-3">
              <QueryContent query={currentProgress} label="student progress" isEmpty={data => !data.total && !remoteSearch} emptyTitle="No lessons for this record">
                {data => data.lessons.length ? (() => {
                  const rows = data.lessons.map(lesson => {
                    const outcome = progressOutcome(lesson);
                    return { lesson, outcome, node: lessonNodeState(lesson, outcome) };
                  });
                  return (
                    <div className="space-y-5">
                      {!remoteSearch && <ProgressSummary rows={rows} totalLessons={learning.data?.total ?? data.total} completedLessons={learning.data?.completed} />}
                      <ol className="min-w-0">
                        {rows.map(({ lesson, outcome }, index) => (
                          <li key={lesson.id} className="min-w-0">
                            <StudentLessonItem
                              lesson={lesson}
                              academyId={academyId}
                              base={base}
                              outcome={outcome}
                              isLast={index === rows.length - 1}
                              nextDone={rows[index + 1]?.node === "done"}
                              badges={
                                <>
                                  {lesson.state !== "archived" && !student?.archivedAt && <AddNote compact reveal name={lesson.title} target={{ studentId: recordId, record: { kind: "content_lesson", id: lesson.id, label: lesson.title } }} />}
                                  {lesson.state === "archived" && <Badge variant="outline">Archived</Badge>}
                                  {lesson.state !== "archived" && !lesson.inPlacement && <Badge variant="outline">Outside placement</Badge>}
                                </>
                              }
                            >
                              <ProgressEvents lesson={lesson} base={base} />
                            </StudentLessonItem>
                          </li>
                        ))}
                      </ol>
                    </div>
                  );
                })() : <NoMatches label="No matching lessons" action="Clear search" onClear={() => setSearch("")} />}
              </QueryContent>
          </TabbedSheetPanel>
          {currentTotal > PAGE && (
            <FloatingSheetFooter className="shrink-0 flex-row items-center justify-between border-t px-6 py-3.5">
              <span className="text-xs text-muted-foreground tabular-nums">
                {page * PAGE + 1}–{Math.min((page + 1) * PAGE, currentTotal)} of {currentTotal}
              </span>
              <nav aria-label={tab === "assessments" ? "Student assessment pages" : "Student progress pages"} className="flex gap-2">
                <Button size="sm" variant="outline" disabled={!page || fetching} onClick={() => { setPage(value => value - 1); if (tab === "assessments") setSearch(""); }}>Previous</Button>
                <Button size="sm" variant="outline" disabled={(page + 1) * PAGE >= currentTotal || fetching} onClick={() => { setPage(value => value + 1); if (tab === "assessments") setSearch(""); }}>Next</Button>
              </nav>
            </FloatingSheetFooter>
          )}
    </TabbedSheet>
  );
}

function ProgressSummary({
  rows,
  totalLessons,
  completedLessons,
}: {
  rows: Array<{ lesson: ProgressLesson; node: ReturnType<typeof lessonNodeState> }>;
  totalLessons: number;
  completedLessons?: number;
}) {
  const counts = { done: 0, partial: 0, attention: 0, locked: 0, idle: 0 };
  for (const row of rows) counts[row.node] += 1;
  const total = rows.length;
  if (!total) return null;
  const headlineTotal = totalLessons > 0 ? totalLessons : total;
  const headlineDone = completedLessons ?? counts.done;
  const headlinePct = headlineTotal > 0 ? Math.round((headlineDone / headlineTotal) * 100) : 0;

  const segments = [
    { key: "done", count: counts.done, label: "completed", color: "bg-primary" },
    { key: "partial", count: counts.partial, label: "in progress", color: "bg-amber-500" },
    { key: "attention", count: counts.attention, label: "needs attention", color: "bg-destructive" },
    { key: "locked", count: counts.locked, label: "locked", color: "bg-muted-foreground/30" },
  ].filter(segment => segment.count > 0);

  return (
    <div className="space-y-2.5 rounded-xl border bg-transparent px-4 py-3.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-semibold tabular-nums">
          {headlineDone} of {headlineTotal} lessons completed
        </span>
        <span className="text-xs font-medium tabular-nums text-muted-foreground">{headlinePct}%</span>
      </div>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label={`${headlineDone} of ${headlineTotal} lessons completed (${headlinePct}%)`}>
        {counts.done > 0 && <span className="h-full bg-primary transition-all" style={{ width: `${(counts.done / total) * 100}%` }} />}
        {counts.partial > 0 && <span className="h-full bg-amber-500 transition-all" style={{ width: `${(counts.partial / total) * 100}%` }} />}
        {counts.attention > 0 && <span className="h-full bg-destructive transition-all" style={{ width: `${(counts.attention / total) * 100}%` }} />}
      </div>
      {segments.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs tabular-nums text-muted-foreground">
          {segments.map(segment => (
            <span key={segment.key} className="inline-flex items-center gap-1.5">
              <span className={`size-2 rounded-full ${segment.color}`} aria-hidden="true" />
              {segment.count} {segment.label}
            </span>
          ))}
        </div>
      )}
    </div>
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
  const sheetLink = useSheetLink();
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
          <Link dir="auto" className="min-w-0 break-words rounded text-sm font-semibold hover:underline focus-visible:ring-2 focus-visible:ring-ring" href={`${base}/${PATHS[item.kind]}/${item.id}`} onClick={sheetLink({ kind: "assessment", type: item.kind, id: item.id, tab: "summary" })}>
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
