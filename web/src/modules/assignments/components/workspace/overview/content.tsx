import { StatStrip } from "@/components/shared/assessment/workspace/stats";
import { OverviewContent } from "@/components/shared/assessment/workspace/overview";
import type { PartRow } from "@/components/shared/assessment/workspace/parts";
import type { MarkFocus } from "../../../focus";
import { useMarks } from "../../../hooks/use-marks";
import { formatScore } from "../../../score";
import type { Assignment } from "../../../types";
import { countLabel, PART_ISSUE_LABELS, PART_KIND_ICONS, PART_KIND_LABELS } from "../../shared/labels";
import { MarkAnalytics } from "./chart";

const number = new Intl.NumberFormat("en");
const percent = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

/** Total marks, students, marking progress, and the average score. */
function Stats({ assignment }: { assignment: Assignment }) {
  const { query } = useMarks(assignment);
  const loading = query.isPending;
  const students = query.data?.students ?? [];
  const marked = students.filter((row) => row.marking === "complete").length;
  const totals = students.filter((row) => row.marking === "complete" && row.total !== null).map((row) => Number(row.total));
  const max = Number(assignment.maxScore);
  const average = totals.length > 0 && max > 0 ? (totals.reduce((sum, total) => sum + total, 0) / totals.length / max) * 100 : null;
  const required = assignment.currentRequiredCount ?? assignment.recipientCount;
  const audience = required + (assignment.optionalEligibleCount ?? 0);
  return (
    <StatStrip stats={[
      { label: "Total marks", value: formatScore(assignment.maxScore) },
      { label: "Audience", value: <>{number.format(audience)}{audience !== required && <span className="text-base font-medium text-muted-foreground"> · {number.format(required)} required</span>}</> },
      { label: "Marked", loading, value: query.data ? number.format(marked) : "—" },
      { label: "Average", loading, value: average === null ? "—" : `${percent.format(average)}%` },
    ]} />
  );
}

function partRows(assignment: Assignment): PartRow[] {
  return assignment.parts.map((part) => {
    const kind = part.kind ?? "legacy";
    return {
      instructions: part.instructions, questions: part.questions,
      id: part.id, position: part.position, title: part.title, Icon: PART_KIND_ICONS[kind], maxScore: part.maxScore,
      detail: `${part.responseMode ? "Essay" : PART_KIND_LABELS[kind]}${part.kind ? ` · ${countLabel(part.responseMode ? "online_questions" : part.kind, part.questions.length)}` : ""}`,
      issues: part.issues.map((issue) => PART_ISSUE_LABELS[issue]),
    };
  });
}

type Props = {
  assignment: Assignment;
  onViewStudents: () => void;
  /** A chart bar was selected: show the students who lost marks on it. */
  onSelectBar: (target: Pick<MarkFocus, "kind" | "id">) => void;
};

export function AssignmentOverview({ assignment, onViewStudents, onSelectBar }: Props) {
  const { query } = useMarks(assignment);
  const scored = !query.data ? undefined : (query.data?.students ?? []).filter((row) => row.total !== null)
    .map((row) => ({ id: row.recordId, name: row.fullName, code: row.studentCode, total: row.total!, complete: row.marking === "complete" }));
  return (
    <div className="flex flex-col gap-4">
      <Stats assignment={assignment} />

      <OverviewContent parts={partRows(assignment)} instructions={assignment.instructions} ready={assignment.ready}
        students={scored} maxScore={assignment.maxScore} onViewStudents={onViewStudents}
        retry={query.isError ? () => void query.refetch() : undefined}>
        <MarkAnalytics assignment={assignment} onSelect={onSelectBar} />
      </OverviewContent>
    </div>
  );
}
