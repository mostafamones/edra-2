import Link from "@/components/shared/link";
import { useState } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, AssignmentsIcon, CheckListIcon, File01Icon, Search01Icon } from "@hugeicons/core-free-icons";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  FloatingSheet,
  FloatingSheetContent,
  FloatingSheetFooter,
  FloatingSheetHeader,
  FloatingSheetTitle,
} from "@/components/ui/floating-sheet";
import { QueryContent } from "@/components/shared/query-content";
import { Segmented } from "@/components/shared/segmented";
import { awaitingMarking, studentAssessmentOptions, type StudentAssessmentData } from "../overview";
import { announcedResults, assessmentTrend } from "../results";
import { ResultsChart } from "./results-chart";

const PATHS = { assignment: "assignments", quiz: "quizzes", exam: "exams" } as const;
const TYPE_ICONS = { assignment: AssignmentsIcon, quiz: CheckListIcon, exam: File01Icon } as const;
const KIND_LABELS = { assignment: "Assignment", quiz: "Quiz", exam: "Exam" } as const;
const TYPE_OPTIONS = [
  { value: "assignment", label: "Assignments" },
  { value: "quiz", label: "Quizzes" },
  { value: "exam", label: "Exams" },
] as const;
type AssessmentKind = (typeof TYPE_OPTIONS)[number]["value"];

const WORK_LABELS: Record<string, string> = {
  expected: "Awaiting submission",
  not_received: "Not submitted",
  submitted: "Submitted",
  late: "Submitted late",
  in_progress: "In progress",
  excused: "Excused",
  missing: "Missing",
};

/** Home-matched assessment trend card with type selector, pending marking queue, and floating history sheet. */
export function StudentAssessments({
  academyId,
  recordId,
  base,
  query,
}: {
  academyId: string;
  recordId: string;
  base: string;
  query: UseQueryResult<StudentAssessmentData, Error>;
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [selectedKind, setSelectedKind] = useState<AssessmentKind | null>(null);
  const laterPage = useQuery({ ...studentAssessmentOptions(academyId, recordId, page || 1), enabled: historyOpen && page > 0 });
  const current = page > 0 ? laterPage : query;
  const items = query.data?.items ?? [];
  const defaultKind: AssessmentKind = TYPE_OPTIONS.find(option => announcedResults(items, option.value).length > 0)?.value
    ?? TYPE_OPTIONS.find(option => items.some(item => item.kind === option.value))?.value
    ?? "assignment";
  const kind = selectedKind ?? defaultKind;
  const trend = assessmentTrend(items, kind);
  const pending = awaitingMarking(items).slice(0, 3);
  const multipleTypes = new Set(items.map(item => item.kind)).size > 1;
  const availableTypes = TYPE_OPTIONS.filter(option => items.some(item => item.kind === option.value) || option.value === kind);

  return (
    <Card id="student-assessments" className="scroll-mt-24 gap-4 rounded-xl py-5 shadow-none" aria-labelledby="student-assessments-title">
      <div className="flex flex-wrap items-start justify-between gap-4 px-5 sm:px-6">
        <div className="space-y-1">
          <h2 id="student-assessments-title" className="text-sm text-muted-foreground">Assessments</h2>
          {query.data && query.data.total > 0 && (
            <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-heading text-4xl font-semibold tabular-nums tracking-tight">
                {trend.average === null ? "—" : `${trend.average}%`}
              </span>
              <span className="text-sm text-muted-foreground tabular-nums">
                {trend.points.length > 0
                  ? `${trend.points.length} announced${trend.delta !== null ? ` · ${trend.delta > 0 ? "+" : ""}${trend.delta} pts latest` : ""}`
                  : `${query.data.total} ${query.data.total === 1 ? "record" : "records"}`}
              </span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {multipleTypes && (
            <Segmented
              label="Assessment type"
              value={kind}
              options={availableTypes.map(option => ({ value: option.value, label: option.label }))}
              onChange={setSelectedKind}
            />
          )}
          {!!query.data?.total && (
            <Button size="sm" variant="outline" onClick={() => setHistoryOpen(true)}>
              View all records
            </Button>
          )}
        </div>
      </div>

      <div className="px-5 sm:px-6">
        <QueryContent query={query} label="student assessments" isEmpty={data => !data.total} emptyTitle="No assessment records">
          {data => (
            <>
              <ResultsChart items={data.items} kind={kind} base={base} sampled={data.total > data.items.length} />
              {data.total > data.items.length && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Results from the {data.items.length} most recently created assessment records
                </p>
              )}
              {pending.length > 0 && (
                <ul className="mt-4 divide-y border-t">
                  {pending.map(item => (
                    <li key={`${item.kind}:${item.id}`} className="flex flex-wrap items-center gap-3 pt-3.5 not-last:pb-3.5">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <h3 dir="auto" className="break-words font-sans text-sm font-semibold">{item.title}</h3>
                        <p className="text-xs text-muted-foreground">
                          {item.kind === "assignment" ? "Assignment" : item.kind === "quiz" ? "Quiz" : "Exam"} · {WORK_LABELS[item.work!] ?? item.work}
                        </p>
                      </div>
                      <Badge variant="secondary">{item.score === null ? "Awaiting marking" : "Marking incomplete"}</Badge>
                      <Button asChild variant="ghost" size="sm">
                        <Link aria-label={`Review work: ${item.title}`} href={`${base}/${PATHS[item.kind]}/${item.id}`}>
                          Review work
                          <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} aria-hidden="true" />
                        </Link>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </QueryContent>
      </div>

      <FloatingSheet open={historyOpen} onOpenChange={open => { setHistoryOpen(open); if (!open) { setPage(0); setSearch(""); } }}>
        <FloatingSheetContent className="w-xl gap-0">
          <FloatingSheetHeader className="shrink-0 border-b px-6 py-5 pr-16">
            <FloatingSheetTitle className="flex items-center gap-2 text-lg font-semibold">
              Assessment history
              {query.data && <Badge variant="secondary" className="tabular-nums">{query.data.total}</Badge>}
            </FloatingSheetTitle>
          </FloatingSheetHeader>
          {!!query.data?.total && (
            <div className="shrink-0 px-6 pt-4 pb-1">
              <div className="relative">
                <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.5} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label={query.data.total > 24 ? "Search loaded assessment records" : "Search assessment records"}
                  placeholder={query.data.total > 24 ? "Search loaded records" : "Search records"}
                  className="pl-9"
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                />
              </div>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-3 pb-5">
            <QueryContent query={current} label="assessment records" isEmpty={data => !data.total} emptyTitle="No assessment records">
              {data => {
                const term = search.trim().toLocaleLowerCase();
                const shown = term ? data.items.filter(item => item.title.toLocaleLowerCase().includes(term)) : data.items;
                return shown.length ? (
                  <TooltipProvider delayDuration={400}>
                    <ul className="space-y-3">
                      {shown.map(item => <AssessmentRecord key={`${item.kind}:${item.id}`} item={item} base={base} />)}
                    </ul>
                  </TooltipProvider>
                ) : (
                  <Empty className="min-h-40 rounded-lg border border-dashed py-8">
                    <EmptyHeader><EmptyTitle className="text-sm font-medium">No matching records</EmptyTitle></EmptyHeader>
                    <EmptyContent><Button variant="outline" size="sm" onClick={() => setSearch("")}>Clear search</Button></EmptyContent>
                  </Empty>
                );
              }}
            </QueryContent>
          </div>
          {current.data && current.data.total > 24 && (
            <FloatingSheetFooter className="shrink-0 flex-row items-center justify-between border-t px-6 py-3.5">
              <span className="text-xs text-muted-foreground tabular-nums">
                {page * 24 + 1}–{Math.min((page + 1) * 24, current.data.total)} of {current.data.total}
              </span>
              <nav aria-label="Student assessment pages" className="flex gap-2">
                <Button size="sm" variant="outline" disabled={!page || current.isFetching} onClick={() => { setPage(value => value - 1); setSearch(""); }}>Previous</Button>
                <Button size="sm" variant="outline" disabled={(page + 1) * 24 >= current.data.total || current.isFetching} onClick={() => { setPage(value => value + 1); setSearch(""); }}>Next</Button>
              </nav>
            </FloatingSheetFooter>
          )}
        </FloatingSheetContent>
      </FloatingSheet>
    </Card>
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
