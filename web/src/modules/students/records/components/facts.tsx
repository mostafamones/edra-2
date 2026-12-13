import { RecordFact as Fact } from "@/components/shared/record-fact";
import { Call02Icon, Mortarboard01Icon, UserAccountIcon, UserGroupIcon } from "@hugeicons/core-free-icons";
import type { StudentRecord } from "../types";
import { formatPhone } from "../validation";

/** Identity facts laid out inside the student overview card. */
export function StudentFacts({ student, grade, track, group }: { student: StudentRecord; grade: string; track?: string; group?: string }) {
  return (
    <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
        <Fact icon={Mortarboard01Icon} label="Placement">
          <span dir="auto">{grade}</span>
          {track && <span className="font-normal text-muted-foreground"> · <span dir="auto">{track}</span></span>}
        </Fact>
        {student.participationType === "in_person" ? (
          <Fact icon={UserGroupIcon} label="Group">
            <span dir="auto">{group}</span>
          </Fact>
        ) : (
          <Fact icon={UserAccountIcon} label="Online account">
            {{ connected: "Connected", suspended: "Suspended", not_connected: "Not connected" }[student.onlineAccount]}
          </Fact>
        )}
        <Fact icon={Call02Icon} label="Student phone">
          <a dir="ltr" href={`tel:${student.studentPhone}`} className="inline-block rounded tabular-nums hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Call student: ${formatPhone(student.studentPhone)}`}>
            {formatPhone(student.studentPhone)}
          </a>
        </Fact>
        <Fact icon={Call02Icon} label="Parent phone">
          <a dir="ltr" href={`tel:${student.parentPhone}`} className="inline-block rounded tabular-nums hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Call parent: ${formatPhone(student.parentPhone)}`}>
            {formatPhone(student.parentPhone)}
          </a>
        </Fact>
    </div>
  );
}
