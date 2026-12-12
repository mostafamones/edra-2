import { AssessmentRecordLabels } from "@/modules/assessments";
import { formatScore } from "@/lib/score";
import { ExamTime } from "../shared/time";
import { CalendarClockIcon, Clock01Icon, UserGroupIcon, Calendar03Icon, ClipboardCheckIcon, UserAccountIcon } from "@hugeicons/core-free-icons";
import { RecordFact } from "@/components/shared/record-fact";
import { useAudienceNames } from "@/components/shared/assessment/workspace/names";
import { AudienceFact } from "@/components/shared/assessment/workspace/audience";
import { AssessmentWorkspacePage } from "@/components/shared/assessment/workspace/page";
import { WorkspaceMenu, WorkspaceView } from "@/components/shared/assessment/workspace/view";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AcademyEntry } from "@/modules/academies";
import { examPermissions } from "../../permissions";
import { loadExam, examQueryKey } from "../../queries";
import type { Exam } from "../../types";
import { ISSUE_LABELS, PHASE_BADGE, PHASE_HINTS, PHASE_LABELS } from "../shared/labels";
import { ArchiveExam } from "./archive";
import { AvailabilityDialog } from "./availability";
import { ExamOverview } from "./overview";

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

function Workspace({ academy, exam }: { academy: AcademyEntry; exam: Exam }) {
  const names = useAudienceNames(academy.id);
  const permissions = examPermissions(academy.role, exam);
  return (
    <WorkspaceView
      noun="exam" route="exams" id={exam.id} title={exam.title} description={exam.instructions}
      createdAt={exam.createdAt} labels={<AssessmentRecordLabels academy={academy} type="exam" id={exam.id} />}
      badge={(
        <Tooltip>
          <TooltipTrigger asChild><Badge variant={PHASE_BADGE[exam.phase]} tabIndex={0}>{PHASE_LABELS[exam.phase]}</Badge></TooltipTrigger>
          <TooltipContent className="max-w-72">{PHASE_HINTS[exam.phase]} {ONLINE_NOTE}</TooltipContent>
        </Tooltip>
      )}
      meta={(
        <>
          <RecordFact icon={UserGroupIcon} label="Audience"><AudienceFact value={exam} names={names} /></RecordFact>
          <RecordFact icon={Clock01Icon} label="Time limit">{exam.timeLimitMinutes ? `${exam.timeLimitMinutes} min` : "Not set"}</RecordFact>
          <RecordFact icon={ClipboardCheckIcon} label="Total marks">{formatScore(exam.effectiveMaxScore)}{exam.effectiveMaxScore !== exam.maxScore && ` of ${formatScore(exam.maxScore)} authored`}</RecordFact>
          <RecordFact icon={UserAccountIcon} label="Students">{exam.counts.eligible} eligible · {exam.counts.inProgress} in progress</RecordFact>
          {(exam.opensAt || exam.closesAt) && <>
            <RecordFact icon={Calendar03Icon} label="Opens"><ExamTime value={exam.opensAt} fallback="Not scheduled" /></RecordFact>
            <RecordFact icon={CalendarClockIcon} label="Closes to new attempts"><ExamTime value={exam.closesAt} fallback="Not scheduled" /></RecordFact>
          </>}
        </>
      )}
      mark={permissions.mark}
      canEdit={permissions.edit} editInMenu={!permissions.editStructure}
      archive={permissions.archive ? <ArchiveExam exam={exam} /> : undefined}
      more={(edit) => (
        <>
          {permissions.availability && <AvailabilityDialog key={exam.version} exam={exam} />}
          {edit && <WorkspaceMenu>{edit}</WorkspaceMenu>}
        </>
      )}
      yearOpen={exam.yearOpen} archived={exam.archivedAt !== null} ready={exam.ready}
      setup={<ul className="list-disc pl-4">{[...new Set(exam.issues.map((issue) => ISSUE_LABELS[issue.issue]))].map((label) => <li key={label}>{label}.</li>)}</ul>}
      overview={(layout) => <ExamOverview academy={academy} exam={exam} layout={layout} />}
    />
  );
}
