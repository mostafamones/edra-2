import Link from "@/components/shared/link";
import { useId } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Alert02Icon,
  AlertCircleIcon,
  ArrowRight01Icon,
  AssignmentsIcon,
  BookOpen01Icon,
  Calendar03Icon,
  CheckmarkCircle02Icon,
  UserBlock01Icon,
} from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cardVariant, type CardVariant } from "@/components/shared/card-variant";
import { Skeleton } from "@/components/ui/skeleton";
import { attendanceInsights } from "@/modules/attendance";
import {
  awaitingMarking,
  expiredUnfinishedLessons,
  missingAssessments,
  pendingCorrections,
  type StudentAssessmentData,
  type StudentAttendanceRow,
  type StudentLearningData,
} from "../overview";
import type { StudentRecord } from "../types";

type Item = {
  key: string;
  title: string;
  detail: string;
  href?: string;
  onAction?: () => void;
  actionLabel?: string;
  icon: typeof AlertCircleIcon;
  tone: string;
};

const LIMIT = 6;
const PATHS = { assignment: "assignments", exam: "exams" } as const;
const KIND_LABELS = { assignment: "Assignment", exam: "Exam" } as const;

/** Observed blockers and pending staff work for this student, modeled on HomeAlerts. */
export function StudentAttention({
  student,
  physical,
  attendance,
  learning,
  assessments,
  base,
  onRestoreAccess,
  onOpen,
  full = false,
  variant,
}: {
  student: StudentRecord;
  physical: boolean;
  attendance: UseQueryResult<StudentAttendanceRow[], Error>;
  learning: UseQueryResult<StudentLearningData, Error>;
  assessments: UseQueryResult<StudentAssessmentData, Error>;
  base: string;
  onRestoreAccess?: () => void;
  /** Makes the whole header open the student overview sheet. */
  onOpen?: () => void;
  /** The sheet's complete, uncapped list. */
  full?: boolean;
  variant?: CardVariant;
}) {
  const headingId = useId();
  const anyPending =
    (physical && attendance.isPending && !attendance.isError) ||
    (learning.isPending && !learning.isError) ||
    (assessments.isPending && !assessments.isError);

  const errors: { label: string; retry: () => void; fetching: boolean }[] = [];
  if (physical && attendance.isError) errors.push({ label: "attendance", retry: () => void attendance.refetch(), fetching: attendance.isFetching });
  if (learning.isError) errors.push({ label: "lessons", retry: () => void learning.refetch(), fetching: learning.isFetching });
  if (assessments.isError) errors.push({ label: "assessments", retry: () => void assessments.refetch(), fetching: assessments.isFetching });

  const items: Item[] = [];

  if (student.manuallySuspended) {
    items.push({
      key: "suspended",
      title: "Online access suspended",
      detail: student.latestSuspensionChange?.reason || "Manual suspension active",
      icon: UserBlock01Icon,
      tone: "bg-destructive/10 text-destructive",
      ...(onRestoreAccess ? { onAction: onRestoreAccess, actionLabel: "Restore" } : {}),
    });
  }

  if (physical && attendance.data) {
    const insights = attendanceInsights(attendance.data);
    const absenceInsight = insights.find(insight => insight.evidence.some(row => row.status === "absent"));
    if (absenceInsight) {
      const latestAbsent = absenceInsight.evidence.find(row => row.status === "absent");
      items.push({
        key: `absence:${latestAbsent?.session_id ?? "recent"}`,
        title: absenceInsight.title,
        detail: "Observed in recent mandatory sessions",
        href: latestAbsent ? `${base}/attendance/${latestAbsent.session_id}` : "#student-attendance",
        icon: Calendar03Icon,
        tone: "bg-destructive/10 text-destructive",
      });
    }
  }

  if (learning.data) {
    for (const lesson of expiredUnfinishedLessons(learning.data.lessons)) {
      const remaining = lesson.progress.total - lesson.progress.completed;
      items.push({
        key: `expired:${lesson.id}`,
        title: lesson.title,
        detail: `Expired · ${remaining} ${remaining === 1 ? "item" : "items"} unfinished`,
        href: `${base}/content/${lesson.id}`,
        icon: BookOpen01Icon,
        tone: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
      });
    }
  }

  if (assessments.data) {
    const seen = new Set<string>();
    for (const item of awaitingMarking(assessments.data.items)) {
      seen.add(`${item.kind}:${item.id}`);
      items.push({
        key: `marking:${item.kind}:${item.id}`,
        title: item.title,
        detail: `${KIND_LABELS[item.kind]} · ${item.score === null ? "Awaiting marking" : "Marking incomplete"}`,
        href: `${base}/${PATHS[item.kind]}/${item.id}`,
        icon: AssignmentsIcon,
        tone: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
      });
    }
    for (const item of pendingCorrections(assessments.data.items)) {
      if (seen.has(`${item.kind}:${item.id}`)) continue;
      seen.add(`${item.kind}:${item.id}`);
      items.push({
        key: `correction:${item.kind}:${item.id}`,
        title: item.title,
        detail: `${KIND_LABELS[item.kind]} · Private mark differs from announced`,
        href: `${base}/${PATHS[item.kind]}/${item.id}`,
        icon: Alert02Icon,
        tone: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
      });
    }
    for (const item of missingAssessments(assessments.data.items)) {
      if (seen.has(`${item.kind}:${item.id}`)) continue;
      items.push({
        key: `missing:${item.kind}:${item.id}`,
        title: item.title,
        detail: `${KIND_LABELS[item.kind]} · ${item.work === "missing" ? "Missing" : "Not submitted"}`,
        href: `${base}/${PATHS[item.kind]}/${item.id}`,
        icon: AlertCircleIcon,
        tone: "bg-destructive/10 text-destructive",
      });
    }
  }

  const shown = full ? items : items.slice(0, LIMIT);

  return (
    <Card aria-labelledby={headingId} className={`min-w-0 shrink-0 gap-0 rounded-xl py-0 ${cardVariant(variant)} ${full ? "" : "xl:max-h-[22rem]"}`}>
      <div className={`group relative flex items-center justify-between gap-2 border-b px-5 py-4 ${onOpen ? "transition-colors hover:bg-muted/40" : ""}`}>
        <h2 id={headingId} className="font-heading text-base font-semibold">
          {/* The button's overlay makes the whole header clickable while the heading keeps its role. */}
          {onOpen ? (
            <button type="button" onClick={onOpen} className="rounded outline-none after:absolute after:inset-0 after:rounded-t-xl focus-visible:after:ring-2 focus-visible:after:ring-ring">
              Needs attention
            </button>
          ) : "Needs attention"}
        </h2>
        <span className="flex items-center gap-2">
          {items.length > 0 && <Badge variant="secondary" className="tabular-nums">{items.length}</Badge>}
          {onOpen && <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />}
        </span>
      </div>

      {errors.length > 0 && (
        <div role="alert" className="space-y-2 border-b bg-destructive/5 px-5 py-3 text-xs">
          {errors.map(entry => (
            <div key={entry.label} className="flex items-center justify-between gap-2">
              <span className="text-destructive">Couldn’t load {entry.label}</span>
              <Button variant="outline" size="sm" className="h-7 px-2 text-xs" disabled={entry.fetching} onClick={entry.retry}>
                {entry.fetching ? "Retrying…" : "Retry"}
              </Button>
            </div>
          ))}
        </div>
      )}

      {anyPending && items.length === 0 ? (
        <div className="space-y-3 p-5" aria-hidden="true">
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
      ) : shown.length > 0 ? (
        // A short right rail (sized by the left column, see details-page) shows about two rows and scrolls the rest, so the snapshot stays readable.
        <ul className={`min-h-0 divide-y ${full ? "" : "overflow-y-auto [@container(max-height:44rem)]:max-h-[8.5rem]"}`}>
          {shown.map(item => (
            <li key={item.key}>
              {item.href ? (
                <Link
                  href={item.href}
                  className="flex items-center gap-3 px-5 py-3 outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${item.tone}`}>
                    <HugeiconsIcon icon={item.icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate text-sm font-medium">{item.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{item.detail}</span>
                  </span>
                  <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              ) : (
                <div className="flex items-center gap-3 px-5 py-3">
                  <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${item.tone}`}>
                    <HugeiconsIcon icon={item.icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate text-sm font-medium">{item.title}</span>
                    <span dir="auto" className="block truncate text-xs text-muted-foreground">{item.detail}</span>
                  </span>
                  {item.onAction && item.actionLabel && (
                    <Button variant="outline" size="sm" onClick={item.onAction}>{item.actionLabel}</Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : !errors.length ? (
        <div className="flex flex-col items-center justify-center gap-2 px-5 py-8 text-center text-sm text-muted-foreground">
          <HugeiconsIcon icon={CheckmarkCircle02Icon} strokeWidth={1.5} className="size-6" aria-hidden="true" />
          <span>No flagged items in loaded records</span>
        </div>
      ) : null}

      {items.length > shown.length && (
        <p className="border-t px-5 py-2.5 text-xs text-muted-foreground">Showing {shown.length} of {items.length} items</p>
      )}
    </Card>
  );
}
