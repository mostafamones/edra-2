import { Award01Icon, Calendar03Icon, CalendarClockIcon, Clock01Icon, UserGroupIcon } from "@hugeicons/core-free-icons";
import { AudienceFact } from "@/components/shared/assessment/workspace/audience";
import { useAudienceNames } from "@/components/shared/assessment/workspace/names";
import { StudentsFact } from "@/components/shared/assessment/workspace/view";
import { RecordFact } from "@/components/shared/record-fact";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";
import { formatScore } from "@/lib/score";
import type { AssessmentDetails } from "../details";

export const shortDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short", year: "numeric",
});

function scheduleDate(iso: string | null) {
  return iso ? <time dateTime={iso}>{shortDate.format(new Date(iso))}</time> : "Not scheduled";
}

export function AssessmentRecordFacts({ details, onStudents }: { details: AssessmentDetails; onStudents: () => void }) {
  const names = useAudienceNames(details.value.academyId);
  const assignment = details.type === "assignment" ? details.value : null;
  const exam = details.type === "exam" ? details.value : null;
  const max = exam?.effectiveMaxScore ?? details.value.maxScore;
  const authored = exam?.maxScore ?? assignment?.authoredMaxScore;
  const required = assignment?.currentRequiredCount ?? assignment?.recipientCount ?? 0;
  const optional = assignment?.optionalEligibleCount ?? 0;
  return (
    <>
      <RecordFact icon={UserGroupIcon} label="Audience"><AudienceFact value={details.value} names={names} /></RecordFact>
      {assignment && <RecordFact icon={CalendarClockIcon} label="Due date">
        {assignment.dueAt ? (
          <Tooltip>
            <TooltipTrigger asChild><time tabIndex={0} dateTime={assignment.dueAt}>{shortDate.format(new Date(assignment.dueAt))}</time></TooltipTrigger>
            <TooltipContent>Advisory only: nothing closes or is rejected when it passes.</TooltipContent>
          </Tooltip>
        ) : "No due date"}
      </RecordFact>}
      {exam && <RecordFact icon={Clock01Icon} label="Time limit">{exam.timeLimitMinutes ? `${exam.timeLimitMinutes} min` : "Not set"}</RecordFact>}
      <RecordFact icon={Award01Icon} label="Total marks">
        {formatScore(max)}{authored && Number(authored) !== Number(max) && ` of ${formatScore(authored)} authored`}
      </RecordFact>
      <StudentsFact onClick={onStudents}>
        {exam ? `${exam.counts.eligible} eligible · ${exam.counts.inProgress} in progress` : <>{required + optional}{optional > 0 && ` · ${required} required`}</>}
      </StudentsFact>
      {exam && (exam.opensAt || exam.closesAt) && <>
        <RecordFact icon={Calendar03Icon} label="Opens">{scheduleDate(exam.opensAt)}</RecordFact>
        <RecordFact icon={CalendarClockIcon} label="Closes to new attempts">{scheduleDate(exam.closesAt)}</RecordFact>
      </>}
    </>
  );
}
