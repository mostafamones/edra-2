import { useState } from "react";
import { CalendarClockIcon, UserGroupIcon, Calendar03Icon, ClipboardCheckIcon } from "@hugeicons/core-free-icons";
import { RecordFact } from "@/components/shared/record-fact";
import { AssessmentWorkspacePage } from "@/components/shared/assessment/workspace/page";
import { WorkspaceView } from "@/components/shared/assessment/workspace/view";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AcademyEntry } from "@/modules/academies";
import { formatAcademyDateTime } from "../../due";
import type { MarkFocus } from "../../focus";
import { assignmentPermissions } from "../../permissions";
import { assignmentQueryKey, loadAssignment } from "../../queries";
import type { Assignment } from "../../types";
import { AssignmentMarking } from "../marking/sheet";
import { AUDIENCE_LABELS, STATE_BADGE, STATE_LABELS } from "../shared/labels";
import { LifecycleActions } from "./lifecycle";
import { AssignmentOverview } from "./overview/content";
import { AssignmentStudents } from "./students/list";
import { useAudienceNames } from "@/components/shared/assessment/workspace/names";
import { AudienceFact } from "@/components/shared/assessment/workspace/audience";

export function AssignmentWorkspace({ id }: { id: string }) {
  return (
    <AssessmentWorkspacePage id={id} noun="assignment" route="assignments" queryKey={assignmentQueryKey} load={loadAssignment}>
      {(academy, assignment) => <Workspace academy={academy} assignment={assignment} />}
    </AssessmentWorkspacePage>
  );
}

function Workspace({ academy, assignment }: { academy: AcademyEntry; assignment: Assignment }) {
  const [focus, setFocus] = useState<MarkFocus | null>(null);
  const permissions = assignmentPermissions(academy.role, assignment);
  const names = useAudienceNames(academy.id);

  return (
    <WorkspaceView
      noun="assignment" route="assignments" id={assignment.id} title={assignment.title} description={assignment.instructions}
      badge={<Badge variant={STATE_BADGE[assignment.state]}>{STATE_LABELS[assignment.state]}</Badge>}
      meta={(
        <>
          <RecordFact icon={UserGroupIcon} label="Audience"><AudienceFact value={assignment} names={names} /></RecordFact>
          <RecordFact icon={CalendarClockIcon} label="Due date">
            {assignment.dueAt ? (
              <Tooltip>
                <TooltipTrigger asChild><time tabIndex={0} dateTime={assignment.dueAt}>{formatAcademyDateTime(assignment.dueAt)}</time></TooltipTrigger>
                <TooltipContent>Advisory only: nothing closes or is rejected when it passes.</TooltipContent>
              </Tooltip>
            ) : "No due date"}
          </RecordFact>
          <RecordFact icon={ClipboardCheckIcon} label="Assigned to">{AUDIENCE_LABELS[assignment.audience]}</RecordFact>
          <RecordFact icon={Calendar03Icon} label="Created">{formatAcademyDateTime(assignment.createdAt)}</RecordFact>
        </>
      )}
      mark={permissions.mark ? <AssignmentMarking assignment={assignment} /> : undefined}
      canEdit={permissions.edit} editInMenu={!permissions.editStructure}
      more={(edit) => <LifecycleActions assignment={assignment} permissions={permissions} edit={edit} />}
      yearOpen={assignment.yearOpen} archived={assignment.state === "archived"} ready={assignment.ready}
      setup="Finish every part’s questions and marks before recording work or marking. Nothing needs to be published."
      overview={(layout) => (
        <AssignmentOverview assignment={assignment} layout={{ ...layout, showStudents: () => { setFocus(null); layout.showStudents(); } }}
          onSelectBar={(target) => { setFocus({ ...target, outcome: "lost" }); layout.showStudents(); }} />
      )}
      students={<AssignmentStudents academy={academy} assignment={assignment} focus={focus} onFocusChange={setFocus} />}
    />
  );
}
