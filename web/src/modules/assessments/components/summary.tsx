import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import type { MouseEventHandler } from "react";
import { IconArrowRight, IconExternalLink } from "@/components/shared/icons";
import { cardVariant } from "@/components/shared/card-variant";
import { LateSkeleton } from "@/components/shared/late-skeleton";
import type { AcademyEntry } from "@/modules/academies";
import { AssessmentRecordLabels } from "./record-labels";
import { shortDate } from "./record-facts";
import { Award01Icon, Calendar03Icon, Clock01Icon, UserGroupIcon } from "@hugeicons/core-free-icons";
import { AudienceFact } from "@/components/shared/assessment/workspace/audience";
import { useAudienceNames } from "@/components/shared/assessment/workspace/names";

import { ScoreDistribution } from "@/components/shared/assessment/workspace/distribution";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { rise } from "@/lib/rise";
import { formatScore, sumScores } from "@/lib/score";
import { cn } from "@/lib/utils";
import { loadMarks, marksQueryKey } from "@/modules/assignments";
import { loadExamStudents, examStudentsQueryKey } from "@/modules/exams";
import type { AssessmentDetails } from "../details";
import { AssessmentStatus, PART_ICONS, partKindLabel } from "./facts";

const number = new Intl.NumberFormat("en");
const percent = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const SHOWN = 5;

/** Each part's kind, questions and marks, in one shape across types. */
function partRows({ type, value }: AssessmentDetails) {
  return value.parts.map((part) => ({
    id: part.id, title: part.title, kind: part.kind, essay: "responseMode" in part && !!part.responseMode,
    questions: type === "assignment" && part.kind === null ? null : part.questions.length,
    marks: "maxScore" in part ? part.maxScore
      : sumScores(part.questions.filter((question) => !("excluded" in question && question.excluded)).map((question) => question.maxScore)) ?? "0",
  }));
}

type Props = { academy: AcademyEntry; details: AssessmentDetails; onViewStudents: () => void; fullPage: string; onOpenPage: MouseEventHandler<HTMLAnchorElement>; onQuestions: (id: string) => void };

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
  const loading = query.isPending;
  const max = Number(maxScore);
  const shares = max > 0 ? query.data?.filter(row => row.complete).map(row => (Number(row.total) / max) * 100) : [];
  const parts = partRows(details);
  const ranked = [...(query.data ?? [])].sort((a, b) => Number(b.total) - Number(a.total) || a.name.localeCompare(b.name)).slice(0, SHOWN);
  const showStudents = loading || Boolean(query.data);
  const showBoth = parts.length > 0 && showStudents;

  const studentsSkeleton = (
    <div aria-hidden="true" className="divide-y">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="flex items-center gap-3 px-4 py-2.5">
          <Skeleton className="rise-in h-4 w-4 rounded" style={rise(index + 1)} />
          <Skeleton className="rise-in h-4 flex-1 rounded" style={rise(index + 1)} />
          <Skeleton className="rise-in h-4 w-14 rounded" style={rise(index + 1)} />
        </div>
      ))}
    </div>
  );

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
          <Button size="xs" variant="outline" className="shrink-0" asChild><a href={fullPage} onClick={onOpenPage}>Open page<IconExternalLink /></a></Button>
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
          <ScoreDistribution scores={shares} className={cardVariant("border")} />
        </div>
      )}

      {(parts.length > 0 || showStudents) && (
        <div className={cn("grid items-stretch gap-4", showBoth && "sm:grid-cols-2")}>
          {parts.length > 0 && (
            <section aria-label="Parts" className="rise-in flex h-full min-w-0 flex-col" style={rise(3)}>
              <Card className={cn(cardVariant("border"), "flex h-full flex-col gap-0 overflow-hidden py-0")}>
                <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
                  <h3 className="text-sm font-medium">Parts</h3>
                  <span className="text-xs text-muted-foreground tabular-nums">{parts.length}</span>
                </div>
                <ol aria-label="Parts" className="divide-y">
                  {parts.map((part, index) => (
                    <li key={part.id}>
                      <Button variant="ghost" className="group h-auto w-full justify-start gap-3 rounded-none px-4 py-2.5 text-left transition-colors hover:bg-muted/50"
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
            <section aria-label="Top students" className="rise-in flex h-full min-w-0 flex-col" style={rise(4)}>
              <Card className={cn(cardVariant("border"), "flex h-full flex-col gap-0 overflow-hidden py-0")}>
                <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
                  <h3 className="text-sm font-medium">Top students</h3>
                  <Button variant="ghost" size="xs" className="-mr-1.5 text-muted-foreground" onClick={onViewStudents}>View all</Button>
                </div>
                <div className="relative flex flex-1 flex-col">
                  <LateSkeleton pending={loading} skeleton={studentsSkeleton} />
                  {!loading && (ranked.length === 0 ? (
                    <Empty className="my-auto border-0 py-6"><EmptyHeader><EmptyTitle className="text-sm">No scores yet</EmptyTitle></EmptyHeader></Empty>
                  ) : (
                    <ol className="divide-y">
                      {ranked.map((student, index) => (
                        <li key={student.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                          <span className="w-4 shrink-0 text-xs text-muted-foreground tabular-nums">{index + 1}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{student.name}</span>
                            {student.code && <span className="block truncate text-xs text-muted-foreground">{student.code}</span>}
                          </span>
                          <span className="shrink-0 text-right tabular-nums">
                            <span className="block text-xs font-medium">
                              {formatScore(student.total)}<span className="font-normal text-muted-foreground"> / {formatScore(maxScore)}</span>
                            </span>
                            <span className="block text-[11px] text-muted-foreground">
                              {!student.complete ? "In progress" : max > 0 ? `${percent.format((Number(student.total) / max) * 100)}%` : "—"}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ol>
                  ))}
                </div>
              </Card>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
