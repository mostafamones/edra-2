import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Call02Icon, Mortarboard01Icon, UserAccountIcon, UserGroupIcon } from "@hugeicons/core-free-icons";
import type { StudentRecord } from "../types";
import { formatPhone } from "../validation";

function Fact({ icon, label, children }: { icon: typeof Call02Icon; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
        <HugeiconsIcon icon={icon} size={18} strokeWidth={1.5} aria-hidden="true" />
      </span>
      <dl className="min-w-0 flex-1 space-y-0.5">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="min-w-0 break-words text-sm font-medium">{children}</dd>
      </dl>
    </div>
  );
}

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
