import type { RecordLayout } from "@/components/shared/assessment/workspace/view";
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
  layout: RecordLayout;
  /** A chart bar was selected: show the students who lost marks on it. */
  onSelectBar: (target: Pick<MarkFocus, "kind" | "id">) => void;
};

export function AssignmentOverview({ assignment, layout, onSelectBar }: Props) {
  const { query } = useMarks(assignment);
  const loading = query.isPending;
  const students = query.data?.students ?? [];
  const marked = students.filter((row) => row.marking === "complete").length;
  const totals = students.filter((row) => row.marking === "complete" && row.total !== null).map((row) => Number(row.total));
  const max = Number(assignment.maxScore);
  const average = totals.length > 0 && max > 0 ? (totals.reduce((sum, total) => sum + total, 0) / totals.length / max) * 100 : null;
  const required = assignment.currentRequiredCount ?? assignment.recipientCount;
  const audience = required + (assignment.optionalEligibleCount ?? 0);
  const scored = !query.data ? undefined : students.filter((row) => row.total !== null)
    .map((row) => ({ id: row.recordId, name: row.fullName, code: row.studentCode, total: row.total!, complete: row.marking === "complete" }));
  return (
    <OverviewContent layout={layout} parts={partRows(assignment)} ready={assignment.ready}
      stats={[
        { target: "parts", label: "Total marks", value: formatScore(assignment.maxScore), sub: `${assignment.parts.length} ${assignment.parts.length === 1 ? "part" : "parts"}` },
        { label: "Students", value: number.format(audience), sub: `${number.format(required)} required` },
        { label: "Marked", pending: loading, value: query.data ? number.format(marked) : "—",
          sub: query.data ? `${students.filter(row => row.marking === "partial").length} partly marked` : null },
        { label: "Average", pending: loading, value: average === null ? "—" : `${percent.format(average)}%`, sub: average === null ? null : "Completed marks" },
      ]}
      students={scored} maxScore={assignment.maxScore}
      retry={query.isError ? () => void query.refetch() : undefined}>
      <MarkAnalytics assignment={assignment} onSelect={onSelectBar} />
    </OverviewContent>
  );
}
