import { sumScores } from "@/lib/score";
import { useQuery } from "@tanstack/react-query";
import { SHEET_KIND_ICONS } from "@/components/shared/assessment/sheet/types";
import type { PartRow } from "@/components/shared/assessment/workspace/parts";
import { AssessmentRecord } from "@/modules/assessments";
import { ExamTime } from "../shared/time";
import { CalendarClockIcon, Clock01Icon, Calendar03Icon } from "@hugeicons/core-free-icons";
import { RecordFact } from "@/components/shared/record-fact";
import { AssessmentWorkspacePage } from "@/components/shared/assessment/workspace/page";
import { WorkspaceMenu } from "@/components/shared/assessment/workspace/view";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AcademyEntry } from "@/modules/academies";
import { examPermissions } from "../../permissions";
import { loadExamStudents, examStudentsQueryKey, loadExam, examQueryKey } from "../../queries";
import type { Exam } from "../../types";
import { ISSUE_LABELS, KIND_LABELS, PHASE_BADGE, PHASE_HINTS, PHASE_LABELS } from "../shared/labels";
import { AvailabilityDialog } from "./availability";

const ONLINE_NOTE =
  "Students can’t take exams online until student accounts are linked to their academy records. Exams don’t need released content. Physical entry, marking and announcement work now.";

export function ExamWorkspace({ id }: { id: string }) {
  return (
    // Phases move with time; refreshing also lets due deadlines settle on read.
    <AssessmentWorkspacePage id={id} noun="exam" route="exams" queryKey={examQueryKey} load={loadExam} refetchMs={30_000}>
      {(academy, exam) => <Workspace academy={academy} exam={exam} />}
    </AssessmentWorkspacePage>
  );
}

const number = new Intl.NumberFormat("en");

function partRows(exam: Exam): PartRow[] {
  return exam.parts.map((part) => {
    const issues = new Set(exam.issues.filter((issue) => issue.id === part.id || part.questions.some((question) => question.id === issue.id)).map((issue) => ISSUE_LABELS[issue.issue]));
    return {
      id: part.id, position: part.position, title: part.title, Icon: SHEET_KIND_ICONS[part.kind],
      maxScore: sumScores(part.questions.filter((question) => !question.excluded).map((question) => question.maxScore)) ?? "0",
      detail: `${KIND_LABELS[part.kind]} · ${part.questions.length} question${part.questions.length === 1 ? "" : "s"}`,
      issues: [...issues],
    };
  });
}

function Workspace({ academy, exam }: { academy: AcademyEntry; exam: Exam }) {
  const query = useQuery({ queryKey: examStudentsQueryKey(academy.id, exam.id), queryFn: () => loadExamStudents(academy.id, exam.id), refetchInterval: 30_000 });
  const loading = query.isPending;
  const results = (query.data ?? []).filter((row) => row.result !== null);
  const complete = results.filter((row) => row.result!.complete);
  const permissions = examPermissions(academy.role, exam);
  return (
    <AssessmentRecord academy={academy} details={{ type: "exam", value: exam }} permissions={permissions}
      parts={partRows(exam)} loaded={!!query.data} loading={loading} retry={query.isError ? () => void query.refetch() : undefined}
      totals={complete.map(row => Number(row.result!.total))}
      progress={{ label: "Submitted", value: number.format(exam.counts.submitted), sub: `${number.format(exam.counts.announced)} announced` }}
      badge={(
        <Tooltip>
          <TooltipTrigger asChild><Badge variant={PHASE_BADGE[exam.phase]} tabIndex={0}>{PHASE_LABELS[exam.phase]}</Badge></TooltipTrigger>
          <TooltipContent className="max-w-72">{PHASE_HINTS[exam.phase]} {ONLINE_NOTE}</TooltipContent>
        </Tooltip>
      )}
      timing={<RecordFact icon={Clock01Icon} label="Time limit">{exam.timeLimitMinutes ? `${exam.timeLimitMinutes} min` : "Not set"}</RecordFact>}
      students={<>{exam.counts.eligible} eligible · {exam.counts.inProgress} in progress</>}
      schedule={(exam.opensAt || exam.closesAt) && <>
        <RecordFact icon={Calendar03Icon} label="Opens"><ExamTime value={exam.opensAt} fallback="Not scheduled" /></RecordFact>
        <RecordFact icon={CalendarClockIcon} label="Closes to new attempts"><ExamTime value={exam.closesAt} fallback="Not scheduled" /></RecordFact>
      </>}
      more={(edit, archive) => (
        <>
          {permissions.availability && <AvailabilityDialog key={exam.version} exam={exam} />}
          {(edit || archive) && <WorkspaceMenu>{edit}{archive}</WorkspaceMenu>}
        </>
      )}
      setup={<ul className="list-disc pl-4">{[...new Set(exam.issues.map((issue) => ISSUE_LABELS[issue.issue]))].map((label) => <li key={label}>{label}.</li>)}</ul>}
    />
  );
}
