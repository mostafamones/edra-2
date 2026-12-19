import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import type { MouseEventHandler } from "react";
import { IconArrowRight, IconExternalLink } from "@/components/shared/icons";
import { cardVariant } from "@/components/shared/card-variant";
import type { AcademyEntry } from "@/modules/academies";
import { AssessmentRecordLabels } from "./record-labels";
import { shortDate } from "./record-facts";
import { Award01Icon, Calendar03Icon, Clock01Icon, UserGroupIcon } from "@hugeicons/core-free-icons";
import { AudienceFact } from "@/components/shared/assessment/workspace/audience";
import { useAudienceNames } from "@/components/shared/assessment/workspace/names";
import { TopStudentsCard } from "@/components/shared/assessment/workspace/top-students";

import { ScoreDistribution } from "@/components/shared/assessment/workspace/distribution";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { rise } from "@/lib/rise";
import { formatScore, sumScores } from "@/lib/score";
import { cn } from "@/lib/utils";
import { loadMarks, marksQueryKey, type MarkFocus } from "@/modules/assignments";
import { loadExamStudents, examStudentsQueryKey } from "@/modules/exams";
import { AssessmentNotes } from "./notes";
import type { AssessmentDetails } from "../details";
import { AssessmentStatus, PART_ICONS, partKindLabel } from "./facts";

const number = new Intl.NumberFormat("en");

/** Mirrors the Overview tab layout: header card, Scores chart, then Parts beside Top students. */
export function OverviewSkeleton({ label = "Loading overview" }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="flex min-w-0 flex-col gap-4">
      <Skeleton className="rise-in h-24 rounded-xl" style={rise(1)} />
      <Skeleton className="rise-in h-64 rounded-xl" style={rise(2)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Skeleton className="rise-in h-44 rounded-xl" style={rise(3)} />
        <Skeleton className="rise-in h-44 rounded-xl" style={rise(4)} />
      </div>
    </div>
  );
}

/** Each part's kind, questions and marks, in one shape across types. */
function partRows({ type, value }: AssessmentDetails) {
  return value.parts.map((part) => ({
    id: part.id, title: part.title, kind: part.kind, essay: "responseMode" in part && !!part.responseMode,
    questions: type === "assignment" && part.kind === null ? null : part.questions.length,
    marks: "maxScore" in part ? part.maxScore
      : sumScores(part.questions.filter((question) => !("excluded" in question && question.excluded)).map((question) => question.maxScore)) ?? "0",
  }));
}

type Props = {
  academy: AcademyEntry;
  details: AssessmentDetails;
  onViewStudents: (focus?: MarkFocus) => void;
  fullPage: string;
  onOpenPage: MouseEventHandler<HTMLAnchorElement>;
  onQuestions: (id: string) => void;
};

/** One layout for every type: header card, score spread, then parts (as complete buttons) inline with top students. */
export function AssessmentSummary({ academy, details, onViewStudents, fullPage, onOpenPage, onQuestions }: Props) {
  const { type, value: { id } } = details;
  // Exams count non-excluded questions only, as the list does.
  const maxScore = details.type === "exam" ? details.value.effectiveMaxScore : details.value.maxScore;
  const academyId = academy.id;
  const names = useAudienceNames(academyId);
  const due = details.type === "assignment" ? details.value.dueAt : null;
  const exam = details.type === "exam" ? details.value : null;
  const assignment = useQuery({
    queryKey: marksQueryKey(academyId, id, "all"), queryFn: () => loadMarks(academyId, id), enabled: type === "assignment", staleTime: 15_000,
    select: data => data.students.filter(row => row.total !== null).map(row => ({
      id: row.recordId, name: row.fullName, code: row.studentCode, total: row.total!, complete: row.marking === "complete",
    })),
  });
  const examQuery = useQuery({
    queryKey: examStudentsQueryKey(academyId, id), queryFn: () => loadExamStudents(academyId, id), enabled: type === "exam", staleTime: 30_000,
    select: data => data.filter(row => row.result !== null).map(row => ({
      id: row.recordId, name: row.fullName, code: row.studentCode, total: row.result!.total, complete: row.result!.complete,
    })),
  });
  const query = type === "assignment" ? assignment : examQuery;
  if (query.isPending && !query.data) return <OverviewSkeleton />;

  const max = Number(maxScore);
  const shares = max > 0 ? query.data?.filter(row => row.complete).map(row => (Number(row.total) / max) * 100) : [];
  const parts = partRows(details);
  const showStudents = Boolean(query.data);
  const showBoth = parts.length > 0 && showStudents;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Card className={cn(cardVariant("border"), "rise-in gap-2.5 p-4")} style={rise(1)}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <h2 dir="auto" className="min-w-0 truncate font-heading text-lg leading-tight font-semibold">{details.value.title}</h2>
            <div className="flex shrink-0 items-center gap-1">
              <AssessmentStatus item={details.type === "assignment"
                ? { type: "assignment", status: details.value.state }
                : { type: "exam", status: details.value.phase, processingPending: details.value.processingPending }} />
              <AssessmentRecordLabels academy={academy} type={type} id={id} compact />
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <AssessmentNotes academyId={academy.id} details={details} compact />
            <Button size="xs" variant="outline" asChild><a href={fullPage} onClick={onOpenPage}>Open page<IconExternalLink /></a></Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <HugeiconsIcon icon={UserGroupIcon} size={16} strokeWidth={1.5} aria-hidden="true" />
            <AudienceFact value={details.value} names={names} />
          </span>
          <span className="inline-flex items-center gap-1.5">
            <HugeiconsIcon icon={Award01Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
            {formatScore(maxScore)} marks
          </span>
          {exam?.timeLimitMinutes ? <span className="inline-flex items-center gap-1.5">
            <HugeiconsIcon icon={Clock01Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
            {exam.timeLimitMinutes} min
          </span> : null}
          {(due || exam?.opensAt || exam?.closesAt) && <span className="inline-flex items-center gap-1.5">
            <HugeiconsIcon icon={Calendar03Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
            {due ? `Due ${shortDate.format(new Date(due))}` : [
              exam?.opensAt && `Opens ${shortDate.format(new Date(exam.opensAt))}`,
              exam?.closesAt && `Closes ${shortDate.format(new Date(exam.closesAt))}`,
            ].filter(Boolean).join(" · ")}
          </span>}
        </div>
      </Card>

      {query.isError && (
        <div role="alert" className="rise-in flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm" style={rise(2)}>
          <p>{query.data ? "Couldn’t refresh assessment scores." : "Couldn’t load assessment scores."}</p>
          <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry scores</Button>
        </div>
      )}

      {!!shares?.length && (
        <div className="rise-in" style={rise(2)}>
          <ScoreDistribution scores={shares} className={cardVariant("border")}
            onSelectRange={(min, max) => onViewStudents({ kind: "range", min, max })} />
        </div>
      )}

      {(parts.length > 0 || showStudents) && (
        <div className={cn("grid items-stretch gap-4", showBoth && "sm:grid-cols-2")}>
          {parts.length > 0 && (
            <section aria-label="Parts" className="rise-in flex h-full min-w-0 flex-col" style={rise(3)}>
              <Card className={cn(cardVariant("border"), "flex h-full flex-col gap-0 overflow-hidden py-0")}>
                <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b px-4">
                  <h3 className="text-sm font-medium">Parts</h3>
                  <span className="text-xs text-muted-foreground tabular-nums">{parts.length}</span>
                </div>
                <ol aria-label="Parts" className="divide-y">
                  {parts.map((part, index) => (
                    <li key={part.id}>
                      <Button variant="ghost" className="group h-auto min-h-[4.875rem] w-full justify-start gap-3 rounded-none px-4 py-4 text-left transition-colors hover:bg-muted/50"
                        onClick={() => onQuestions(part.id)}>
                        <HugeiconsIcon icon={PART_ICONS[part.kind ?? "legacy"]} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{part.title || `Part ${index + 1}`}</span>
                          <span className="block truncate text-xs font-normal text-muted-foreground">
                            {part.essay ? "Essay" : partKindLabel(type, part.kind)}
                            {part.questions !== null && ` · ${number.format(part.questions)} question${part.questions === 1 ? "" : "s"}`}
                          </span>
                        </span>
                        <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">{formatScore(part.marks)} marks</span>
                        <IconArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                </ol>
              </Card>
            </section>
          )}

          {showStudents && (
            <TopStudentsCard students={query.data} maxScore={maxScore} onViewAll={() => onViewStudents()} variant="border" className="rise-in" />
          )}
        </div>
      )}
    </div>
  );
}
