import { Badge } from "@/components/ui/badge";
import { formatAcademyDateTime } from "@/lib/academy-time";

import type { LearningAttendanceData } from "../server";
import { AcademySections, ItemRow } from "./section";

const STATUS = {
  present: { label: "Present", tone: "default" },
  late: { label: "Late", tone: "secondary" },
  absent: { label: "Absent", tone: "destructive" },
  excused: { label: "Excused", tone: "outline" },
} as const;

/**
 * Finalized attendance of the current year, newest first. Attending another class keeps its own row, so an
 * original absence stays visible beside it.
 */
export function LearningAttendance({ data: { scope, groups, academies } }: { data: LearningAttendanceData }) {
  return (
    <AcademySections title="Attendance" section="attendance" empty="No attendance records" groups={groups} scope={scope} academies={academies}>
      {(item) => (
        <ItemRow key={item.sessionId} title={item.title} badge={<Badge variant={STATUS[item.status].tone}>{STATUS[item.status].label}</Badge>}
          meta={<>
            <time dateTime={item.startedAt}>{formatAcademyDateTime(item.startedAt)}</time>
            {!item.mandatory && <span>Optional</span>}
            {item.origin === "unexpected" && <span>Another class</span>}
          </>} />
      )}
    </AcademySections>
  );
}
