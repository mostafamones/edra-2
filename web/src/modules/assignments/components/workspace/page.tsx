import type { PartRow } from "@/components/shared/assessment/workspace/parts";
import { useMarks } from "../../hooks/use-marks";
import { markBars } from "../../analytics";
import { AssessmentRecord } from "@/modules/assessments";
import { AssessmentWorkspacePage } from "@/components/shared/assessment/workspace/page";
import { Badge } from "@/components/ui/badge";
import type { AcademyEntry } from "@/modules/academies";
import { assignmentPermissions } from "../../permissions";
import { assignmentQueryKey, loadAssignment } from "../../queries";
import type { Assignment } from "../../types";
import { countLabel, PART_ISSUE_LABELS, PART_KIND_ICONS, PART_KIND_LABELS, STATE_BADGE, STATE_LABELS } from "../shared/labels";
import { LifecycleActions } from "./lifecycle";

export function AssignmentWorkspace({ id }: { id: string }) {
  return (
    <AssessmentWorkspacePage id={id} noun="assignment" route="assignments" queryKey={assignmentQueryKey} load={loadAssignment}>
      {(academy, assignment) => <Workspace academy={academy} assignment={assignment} />}
    </AssessmentWorkspacePage>
  );
}

const number = new Intl.NumberFormat("en");

function partRows(assignment: Assignment): PartRow[] {
  return assignment.parts.map((part) => {
    const kind = part.kind ?? "legacy";
    return {
      id: part.id, position: part.position, title: part.title, Icon: PART_KIND_ICONS[kind], maxScore: part.maxScore,
      detail: `${part.responseMode ? "Essay" : PART_KIND_LABELS[kind]}${part.kind ? ` · ${countLabel(part.responseMode ? "online_questions" : part.kind, part.questions.length)}` : ""}`,
      issues: part.issues.map((issue) => PART_ISSUE_LABELS[issue]),
    };
  });
}

function Workspace({ academy, assignment }: { academy: AcademyEntry; assignment: Assignment }) {
  const permissions = assignmentPermissions(academy.role, assignment);
  const { query } = useMarks(assignment);
  const loading = query.isPending;
  const students = query.data?.students ?? [];
  const marked = students.filter((row) => row.marking === "complete").length;
  const totals = students.filter((row) => row.marking === "complete" && row.total !== null).map((row) => Number(row.total));
  const ranked = query.data
    ? students.filter((row) => row.total !== null).map((row) => ({
        id: row.recordId, name: row.fullName, code: row.studentCode, total: row.total!, complete: row.marking === "complete",
      }))
    : undefined;

  return (
    <AssessmentRecord academy={academy} details={{ type: "assignment", value: assignment }} permissions={permissions}
      parts={partRows(assignment)} loaded={!!query.data} loading={loading} retry={query.isError ? () => void query.refetch() : undefined}
      totals={totals} ranked={ranked} groups={markBars(assignment, students)}
      progress={{ label: "Marked", pending: loading, value: query.data ? number.format(marked) : "—",
        sub: query.data ? `${students.filter(row => row.marking === "partial").length} partly marked` : null }}
      badge={<Badge variant={STATE_BADGE[assignment.state]}>{STATE_LABELS[assignment.state]}</Badge>}
      more={(edit, archive) => <LifecycleActions assignment={assignment} permissions={permissions} edit={edit} archive={archive} />}
      setup="Finish every part’s questions and marks before recording work or marking. Nothing needs to be published."
    />
  );
}
