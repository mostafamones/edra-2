import Link from "@/components/shared/link";
import type { UseQueryResult } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { QueryContent } from "@/components/shared/query-content";
import { ResultsCard, TYPE_ICONS } from "@/components/shared/student-overview/results-card";
import { awaitingMarking, type StudentAssessmentData } from "../overview";

export { TYPE_ICONS };
export const PATHS = { assignment: "assignments", exam: "exams" } as const;
export const KIND_LABELS = { assignment: "Assignment", exam: "Exam" } as const;

export const WORK_LABELS: Record<string, string> = {
  expected: "Awaiting submission",
  not_received: "Not submitted",
  submitted: "Submitted",
  late: "Submitted late",
  in_progress: "In progress",
  excused: "Excused",
  missing: "Missing",
};

/** The staff record's assessment card: the shared trend plus the queue waiting for marking; full records open in the progress sheet. */
export function StudentAssessments({
  base,
  query,
  onViewAll,
}: {
  base: string;
  query: UseQueryResult<StudentAssessmentData, Error>;
  onViewAll: () => void;
}) {
  const data = query.data;
  const pending = awaitingMarking(data?.items ?? []).slice(0, 3);
  return (
    <ResultsCard
      items={data?.items}
      total={data?.total ?? 0}
      href={(kind, id) => `${base}/${PATHS[kind as keyof typeof PATHS]}/${id}`}
      onViewAll={onViewAll}
      sampled={!!data && data.total > data.items.length}
      fallback={<QueryContent query={query} label="student assessments" isEmpty={() => false} emptyTitle="No assessment records">{() => null}</QueryContent>}
      note={data && data.total > data.items.length && (
        <p className="mt-2 text-xs text-muted-foreground">
          Results from the {data.items.length} most recently created assessment records
        </p>
      )}
      footer={pending.length > 0 && (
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
    />
  );
}
