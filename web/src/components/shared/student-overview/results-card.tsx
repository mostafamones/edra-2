import { useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, AssignmentsIcon, File01Icon } from "@hugeicons/core-free-icons";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Segmented } from "@/components/shared/segmented";
import { announcedResults, assessmentTrend, type StudentResult } from "./trends";
import { ResultsChart } from "./results-chart";

export const TYPE_ICONS = { assignment: AssignmentsIcon, exam: File01Icon } as const;
const TYPE_OPTIONS = [
  { value: "assignment", label: "Assignments" },
  { value: "exam", label: "Exams" },
] as const;
type AssessmentKind = (typeof TYPE_OPTIONS)[number]["value"] | "all";

/**
 * Home-matched assessment trend card with a type selector. `items` undefined shows `fallback` (loading or error);
 * `footer` sits under the chart, such as work still waiting for a result.
 */
export function ResultsCard({ items, total, href, onViewAll, fallback, note, sampled = false, footer, className }: {
  items: StudentResult[] | undefined;
  /** Every record behind `items`, which may be a sample of them. */
  total: number;
  href: (kind: string, id: string) => string | null;
  onViewAll: () => void;
  fallback?: ReactNode;
  note?: ReactNode;
  sampled?: boolean;
  footer?: ReactNode;
  className?: string;
}) {
  const [selectedKind, setSelectedKind] = useState<AssessmentKind | null>(null);
  const list = items ?? [];
  const defaultKind: AssessmentKind = TYPE_OPTIONS.find(option => announcedResults(list, option.value).length > 0)?.value
    ?? TYPE_OPTIONS.find(option => list.some(item => item.kind === option.value))?.value
    ?? "assignment";
  const kind = selectedKind ?? defaultKind;
  const trend = assessmentTrend(list, kind);
  const multipleTypes = new Set(list.map(item => item.kind)).size > 1;
  const availableTypes = TYPE_OPTIONS.filter(option => list.some(item => item.kind === option.value) || option.value === kind);
  // "All" averages every announced type together; offered only when there is more than one type.

  return (
    <Card id="student-assessments" className={`scroll-mt-24 gap-4 rounded-xl py-5 ${className ?? "flex-1"}`} aria-labelledby="student-assessments-title">
      <div className="flex flex-wrap items-start justify-between gap-4 px-5 sm:px-6">
        <div className="space-y-1">
          <h2 id="student-assessments-title" className="text-sm text-muted-foreground">Assessments</h2>
          {items && total > 0 && (
            <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-heading text-4xl font-semibold tabular-nums tracking-tight">
                {trend.average === null ? "—" : `${trend.average}%`}
              </span>
              <span className="text-sm text-muted-foreground tabular-nums">
                {trend.points.length > 0
                  ? `${trend.points.length} announced${trend.delta !== null ? ` · ${trend.delta > 0 ? "+" : ""}${trend.delta} pts latest` : ""}`
                  : `${total} ${total === 1 ? "record" : "records"}`}
              </span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {multipleTypes && (
            <Segmented
              label="Assessment type"
              value={kind}
              options={[
                { value: "all" as const, hint: "All assessments", label: "All" },
                ...availableTypes.map(option => ({ value: option.value, hint: option.label, label: <HugeiconsIcon icon={TYPE_ICONS[option.value]} strokeWidth={1.5} className="size-4" aria-hidden="true" /> })),
              ]}
              onChange={setSelectedKind}
            />
          )}
          {items && total > 0 && (
            <Button size="sm" variant="outline" onClick={onViewAll}>
              View all
              <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col px-5 sm:px-6">
        {!items ? fallback : total === 0 ? (
          <Empty className="min-h-44 rounded-lg border border-dashed py-10">
            <EmptyHeader><EmptyTitle className="text-sm font-medium">No assessment records</EmptyTitle></EmptyHeader>
          </Empty>
        ) : (
          <>
            <ResultsChart items={list} kind={kind} href={href} sampled={sampled} />
            {note}
            {footer}
          </>
        )}
      </div>
    </Card>
  );
}
