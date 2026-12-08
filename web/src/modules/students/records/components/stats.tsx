import type { UseQueryResult } from "@tanstack/react-query";
import type { CardVariant } from "@/components/shared/card-variant";
import { TrendCards, signed, trendTone as tone, type TrendStat } from "@/components/shared/student-overview/trend-cards";
import { studentAttendanceSummary } from "@/modules/attendance";
import {
  attendanceWindowRate,
  awaitingMarking,
  learningSnapshot,
  weeklyAttendanceTrend,
  type StudentAssessmentData,
  type StudentAttendanceRow,
  type StudentLearningData,
} from "../overview";
import { assessmentTrend } from "../results";

type Stat = TrendStat & { tab?: "assessments" | "progress" };
const KIND_LABELS: Record<string, string> = { assignment: "Assignments", exam: "Exams" };

/** Home-matched headline KPI strip with faint full-bleed trend sparklines. */
export function StudentStats({
  physical,
  attendance,
  learning,
  assessments,
  onOpen,
  recordHref,
  variant,
}: {
  physical: boolean;
  attendance: UseQueryResult<StudentAttendanceRow[], Error>;
  learning: UseQueryResult<StudentLearningData, Error>;
  assessments: UseQueryResult<StudentAssessmentData, Error>;
  onOpen: (tab: "assessments" | "progress") => void;
  /** Set inside the progress sheet: attendance links to the record page and assessments opens its tab. */
  recordHref?: string;
  variant?: CardVariant;
}) {
  const stats: Stat[] = [];

  if (physical) {
    const rows = attendance.data;
    const summary = rows ? studentAttendanceSummary(rows) : null;
    const weeks = rows ? weeklyAttendanceTrend(rows) : [];
    const last4 = attendanceWindowRate(weeks.slice(-4));
    const prior4 = attendanceWindowRate(weeks.slice(-8, -4));
    const totalCounted = summary ? summary.present + summary.late + summary.absent : 0;
    const displayRate = last4 ?? (summary?.rate !== null && summary?.rate !== undefined ? Math.round(summary.rate) : null);
    const delta = last4 !== null && prior4 !== null ? last4 - prior4 : null;

    stats.push({
      label: last4 !== null ? "Attendance · 4 weeks" : "Mandatory attendance",
      value: attendance.isError || displayRate === null ? "—" : `${displayRate}%`,
      delta: delta !== null ? `${signed(delta)} pts` : null,
      sub: attendance.isError
        ? "Couldn’t load"
        : delta !== null
          ? "vs prior 4 weeks"
          : totalCounted > 0
            ? `${summary!.present + summary!.late} of ${totalCounted} sessions`
            : "No finalized sessions",
      tone: delta !== null ? tone(delta) : "flat",
      spark: weeks.length ? weeks.slice(-12).map(w => w.rate) : null,
      href: `${recordHref ?? ""}#student-attendance`,
      pending: attendance.isPending && !attendance.isError,
    });
  }

  // Pick the most recently announced assessment type so incompatible types are never averaged together.
  const assessmentItems = assessments.data?.items ?? [];
  const latestByKind = (["assignment", "exam"] as const)
    .map(kind => ({ kind, trend: assessmentTrend(assessmentItems, kind) }))
    .filter(entry => entry.trend.latest !== undefined)
    .sort((a, b) => (b.trend.latest?.timestamp ?? 0) - (a.trend.latest?.timestamp ?? 0));
  const primaryAssessment = latestByKind[0];
  const pendingCount = awaitingMarking(assessmentItems).length;

  stats.push({
    label: primaryAssessment ? `${KIND_LABELS[primaryAssessment.kind]} · avg` : "Assessments",
    value: assessments.isError || !primaryAssessment || primaryAssessment.trend.average === null ? "—" : `${primaryAssessment.trend.average}%`,
    delta: primaryAssessment?.trend.delta !== null && primaryAssessment?.trend.delta !== undefined ? `${signed(primaryAssessment.trend.delta)} pts` : null,
    sub: assessments.isError
      ? "Couldn’t load"
      : primaryAssessment
        ? primaryAssessment.trend.delta !== null
          ? "latest vs previous"
          : `${primaryAssessment.trend.points.length} announced`
        : pendingCount > 0
          ? `${pendingCount} awaiting marking`
          : "No announced results",
    tone: primaryAssessment?.trend.delta !== null && primaryAssessment?.trend.delta !== undefined
      ? tone(primaryAssessment.trend.delta)
      : "flat",
    spark: primaryAssessment ? primaryAssessment.trend.points.map(point => Math.round(point.percent)) : null,
    href: recordHref ? null : "#student-assessments",
    tab: "assessments",
    pending: assessments.isPending && !assessments.isError,
  });

  const snapshot = learning.data ? learningSnapshot(learning.data) : null;
  const lessonPct = snapshot && snapshot.total > 0 ? Math.round((snapshot.completed / snapshot.total) * 100) : null;

  stats.push({
    label: "Lessons completed",
    value: learning.isError || !snapshot ? "—" : `${snapshot.completed} / ${snapshot.total}`,
    delta: lessonPct !== null ? `${lessonPct}%` : null,
    sub: learning.isError
      ? "Couldn’t load"
      : snapshot
        ? snapshot.total > 0
          ? `${snapshot.started} started`
          : "No published lessons"
        : null,
    tone: "flat",
    spark: snapshot ? snapshot.lessonSeries : null,
    href: null,
    tab: "progress",
    pending: learning.isPending && !learning.isError,
  });

  const itemsPct = snapshot && snapshot.items.total > 0 ? Math.round((snapshot.items.completed / snapshot.items.total) * 100) : null;
  const expiredUnfinished = snapshot?.expiredUnfinished.length ?? 0;

  stats.push({
    label: snapshot && snapshot.total > snapshot.loaded ? "Tracked items · loaded" : "Tracked items",
    value: learning.isError || !snapshot ? "—" : `${snapshot.items.completed} / ${snapshot.items.total}`,
    delta: expiredUnfinished > 0 ? `${expiredUnfinished} expired` : itemsPct !== null ? `${itemsPct}%` : null,
    sub: learning.isError
      ? "Couldn’t load"
      : expiredUnfinished > 0
        ? "unfinished"
        : snapshot
          ? snapshot.items.total > 0
            ? `${snapshot.access.active} available ${snapshot.access.active === 1 ? "lesson" : "lessons"}`
            : "No tracked items"
          : null,
    tone: expiredUnfinished > 0 ? "down" : "flat",
    spark: snapshot ? snapshot.lessonSeries : null,
    href: null,
    tab: "progress",
    pending: learning.isPending && !learning.isError,
  });

  return <TrendCards stats={stats.map(stat => ({ ...stat, onClick: stat.tab && (() => onOpen(stat.tab!)) }))} variant={variant} />;
}
