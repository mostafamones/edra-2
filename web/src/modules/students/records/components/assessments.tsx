import Link from "@/components/shared/link";
import { useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, AssignmentsIcon, File01Icon } from "@hugeicons/core-free-icons";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { QueryContent } from "@/components/shared/query-content";
import { Segmented } from "@/components/shared/segmented";
import { awaitingMarking, type StudentAssessmentData } from "../overview";
import { announcedResults, assessmentTrend } from "../results";
import { ResultsChart } from "./results-chart";

export const PATHS = { assignment: "assignments", exam: "exams" } as const;
export const TYPE_ICONS = { assignment: AssignmentsIcon, exam: File01Icon } as const;
export const KIND_LABELS = { assignment: "Assignment", exam: "Exam" } as const;
const TYPE_OPTIONS = [
  { value: "assignment", label: "Assignments" },
  { value: "exam", label: "Exams" },
] as const;
type AssessmentKind = (typeof TYPE_OPTIONS)[number]["value"];

export const WORK_LABELS: Record<string, string> = {
  expected: "Awaiting submission",
  not_received: "Not submitted",
  submitted: "Submitted",
  late: "Submitted late",
  in_progress: "In progress",
  excused: "Excused",
  missing: "Missing",
};

/** Home-matched assessment trend card with type selector and pending marking queue; full records open in the progress sheet. */
export function StudentAssessments({
  base,
  query,
  onViewAll,
}: {
  base: string;
  query: UseQueryResult<StudentAssessmentData, Error>;
  onViewAll: () => void;
}) {
  const [selectedKind, setSelectedKind] = useState<AssessmentKind | null>(null);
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
    <Card id="student-assessments" className="scroll-mt-24 flex-1 gap-4 rounded-xl py-5 shadow-none" aria-labelledby="student-assessments-title">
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
              options={availableTypes.map(option => ({ value: option.value, hint: option.label, label: <HugeiconsIcon icon={TYPE_ICONS[option.value]} strokeWidth={1.5} className="size-4" aria-hidden="true" /> }))}
              onChange={setSelectedKind}
            />
          )}
          {!!query.data?.total && (
            <Button size="sm" variant="outline" onClick={onViewAll}>
              View all
              <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col px-5 sm:px-6">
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
                          {item.kind === "assignment" ? "Assignment" : "Exam"} · {WORK_LABELS[item.work!] ?? item.work}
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

    </Card>
  );
}
