import type { ComponentProps, ReactNode } from "react";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Call02Icon, Mortarboard01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "cn";
import { cardVariant, type CardVariant } from "@/components/shared/card-variant";
import type { AcademyEntry } from "@/modules/academies";
import { formatPhone } from "../validation";
import type { StudentRecord } from "../types";
import { StandingBadge } from "./standing-badge";
import { StudentRecordLabels } from "./record-labels";

/** Who a student is at a glance: name, standing, labels, student phone and level. Shared by the student sheet and anywhere a student record is previewed. */
export function StudentCard({
  academy,
  student,
  level,
  recordHref,
  actions,
  variant,
  className,
  ...props
}: { academy: AcademyEntry; student: StudentRecord; level: string; recordHref?: string; actions?: ReactNode; variant?: CardVariant } & Omit<ComponentProps<typeof Card>, "children">) {
  return (
    <Card className={cn("gap-2.5 rounded-xl p-4", cardVariant(variant), className)} {...props}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h3 dir="auto" className="min-w-0 truncate font-heading text-lg leading-tight font-semibold">{student.fullName}</h3>
          {/* Standing and labels sit together at the labels button's height. */}
          <div className="flex shrink-0 items-center gap-1">
            {student.standing && <StandingBadge standing={student.standing} className="h-6" />}
            <StudentRecordLabels academy={academy} recordId={student.id} labelIds={student.labelIds} compact />
          </div>
        </div>
        {(actions || recordHref) && <div className="flex shrink-0 items-center gap-1">
          {actions}
          {recordHref && (
          <Button asChild variant="outline" size="xs" className="shrink-0">
            <Link href={recordHref}>
              Record
              <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} data-icon="inline-end" aria-hidden="true" />
            </Link>
          </Button>
          )}
        </div>}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <a dir="ltr" href={`tel:${student.studentPhone}`} className="inline-flex items-center gap-1.5 rounded tabular-nums hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Call student: ${formatPhone(student.studentPhone)}`}>
          <HugeiconsIcon icon={Call02Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
          {formatPhone(student.studentPhone)}
        </a>
        <span className="inline-flex items-center gap-1.5">
          <HugeiconsIcon icon={Mortarboard01Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
          <span dir="auto">{level}</span>
        </span>
      </div>
    </Card>
  );
}
