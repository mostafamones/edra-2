import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import type { MouseEventHandler } from "react";
import { IconArrowRight, IconExternalLink } from "@/components/shared/icons";
import { cardVariant } from "@/components/shared/card-variant";
import { describeAudience, useAudienceNames } from "@/components/shared/assessment/workspace/names";
import { formatAcademyDateTime } from "@/lib/academy-time";

import { ScoreDistribution } from "@/components/shared/assessment/workspace/distribution";

import { SectionHeader } from "@/components/shared/section-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatScore, sumScores } from "@/lib/score";
import { loadMarks, marksQueryKey } from "@/modules/assignments";
import { loadExamStudents, examStudentsQueryKey } from "@/modules/exams";
import type { AssessmentDetails } from "../details";
import { PART_ICONS, partKindLabel } from "./facts";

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

type Props = { academyId: string; details: AssessmentDetails; onViewStudents: () => void; fullPage: string; onOpenPage: MouseEventHandler<HTMLAnchorElement>; onQuestions: (id: string) => void };

/** One layout for every type: the score spread, the parts as cards, then the top students. */
export function AssessmentSummary({ academyId, details, onViewStudents, fullPage, onOpenPage, onQuestions }: Props) {
  const { type, value: { id } } = details;
  // Exams count non-excluded questions only, as the list does.
  const maxScore = details.type === "exam" ? details.value.effectiveMaxScore : details.value.maxScore;
  const names = useAudienceNames(academyId);
  const assignment = useQuery({
    queryKey: marksQueryKey(academyId, id, "all"), queryFn: () => loadMarks(academyId, id), enabled: type === "assignment", staleTime: 15_000,
    select: data => data.students.filter(row => row.total !== null).map(row => ({
      id: row.recordId, name: row.fullName, code: row.studentCode, total: row.total!, complete: row.marking === "complete",
    })),
  });
  const exam = useQuery({
    queryKey: examStudentsQueryKey(academyId, id), queryFn: () => loadExamStudents(academyId, id), enabled: type === "exam", staleTime: 30_000,
    select: data => data.filter(row => row.result !== null).map(row => ({
      id: row.recordId, name: row.fullName, code: row.studentCode, total: row.result!.total, complete: row.result!.complete,
    })),
  });
  const query = type === "assignment" ? assignment : exam;
  const loading = query.isPending;
  const max = Number(maxScore);
  const shares = max > 0 ? query.data?.filter(row => row.complete).map(row => (Number(row.total) / max) * 100) : [];
  const parts = partRows(details);
  const ranked = [...(query.data ?? [])].sort((a, b) => Number(b.total) - Number(a.total) || a.name.localeCompare(b.name)).slice(0, SHOWN);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Card className={`${cardVariant("border")} gap-2 p-4`}>
        <div className="flex items-center justify-between gap-3">
          <h2 dir="auto" className="min-w-0 font-heading text-lg font-semibold wrap-anywhere">{details.value.title}</h2>
          <Button size="xs" variant="outline" asChild><a href={fullPage} onClick={onOpenPage}>Open page<IconExternalLink /></a></Button>
        </div>
        {details.value.instructions && <p dir="auto" className="whitespace-pre-wrap text-muted-foreground wrap-anywhere">{details.value.instructions}</p>}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>{describeAudience(details.value, names)}</span>
          <span>{formatScore(maxScore)} marks</span>
          {details.type === "assignment" && details.value.dueAt && <span>Due {formatAcademyDateTime(details.value.dueAt)}</span>}
          {details.type === "exam" && details.value.timeLimitMinutes && <span>{details.value.timeLimitMinutes} min</span>}
        </div>
      </Card>
      {parts.length > 0 && (
        <section className="space-y-2">
          <SectionHeader unpadded title="Parts" />
          <Card className={`${cardVariant("border")} gap-0 py-0`}>
            <ul aria-label="Parts" className="divide-y">
              {parts.map((part, index) => (
                <li key={part.id}>
                  <Button variant="ghost" className="h-auto w-full justify-start gap-3 rounded-none px-4 py-3 text-left" onClick={() => onQuestions(part.id)}>
                    <HugeiconsIcon icon={PART_ICONS[part.kind ?? "legacy"]} strokeWidth={1.5} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{part.title || `Part ${index + 1}`}</span>
                      <span className="block truncate text-xs font-normal text-muted-foreground">
                        {part.essay ? "Essay" : partKindLabel(type, part.kind)}
                        {part.questions !== null && ` · ${number.format(part.questions)} question${part.questions === 1 ? "" : "s"}`}
                      </span>
                    </span>
                    <span className="tabular-nums">{formatScore(part.marks)} marks</span>
                    <IconArrowRight aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}
      {query.isError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2">
        <p>{query.data ? "Couldn’t refresh assessment scores." : "Couldn’t load assessment scores."}</p>
        <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry scores</Button>
      </div>}
      {!!shares?.length && <ScoreDistribution scores={shares} className={cardVariant("border")} />}
      {(loading || query.data) && (
        <section className="flex flex-col gap-2">
          <SectionHeader unpadded title="Top students" action={<Button variant="ghost" size="sm" onClick={onViewStudents}>View all</Button>} />
          {loading ? <Skeleton className="h-24" /> : ranked.length === 0 ? (
            <Empty className="border py-6"><EmptyHeader><EmptyTitle className="text-sm">No scores yet</EmptyTitle></EmptyHeader></Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">#</TableHead>
                  <TableHead>Student</TableHead>
                  <TableHead className="text-right">Score</TableHead>
                  <TableHead className="text-right">%</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ranked.map((student, index) => (
                  <TableRow key={student.id}>
                    <TableCell className="text-muted-foreground tabular-nums">{index + 1}</TableCell>
                    <TableCell className="max-w-56">
                      <span className="block truncate font-medium">{student.name}</span>
                      {student.code && <span className="block text-xs text-muted-foreground">{student.code}</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatScore(student.total)}<span className="text-muted-foreground"> / {formatScore(maxScore)}</span>
                      {!student.complete && <span className="block text-xs text-muted-foreground">In progress</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{max > 0 ? `${percent.format((Number(student.total) / max) * 100)}%` : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      )}
    </div>
  );
}
