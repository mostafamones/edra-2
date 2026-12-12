import { sumScores } from "@/lib/score";
import { useQuery } from "@tanstack/react-query";

import { SHEET_KIND_ICONS } from "@/components/shared/assessment/sheet/types";
import { ScoreDistribution } from "@/components/shared/assessment/workspace/distribution";
import { OverviewContent } from "@/components/shared/assessment/workspace/overview";
import type { PartRow } from "@/components/shared/assessment/workspace/parts";
import type { RecordLayout } from "@/components/shared/assessment/workspace/view";
import type { AcademyEntry } from "@/modules/academies";
import { loadExamStudents, examStudentsQueryKey } from "../../queries";
import type { Exam } from "../../types";
import { ISSUE_LABELS, KIND_LABELS } from "../shared/labels";

const number = new Intl.NumberFormat("en");
const percent = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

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

export function ExamOverview({ academy, exam, layout }: { academy: AcademyEntry; exam: Exam; layout: RecordLayout }) {
  const query = useQuery({ queryKey: examStudentsQueryKey(academy.id, exam.id), queryFn: () => loadExamStudents(academy.id, exam.id), refetchInterval: 30_000 });
  const loading = query.isPending;
  const results = (query.data ?? []).filter((row) => row.result !== null);
  const complete = results.filter((row) => row.result!.complete);
  const max = Number(exam.effectiveMaxScore);
  const shares = max > 0 ? complete.map((row) => (Number(row.result!.total) / max) * 100) : [];
  const average = shares.length > 0 ? shares.reduce((sum, share) => sum + share, 0) / shares.length : null;
  const { counts } = exam;

  return (
    <OverviewContent layout={layout} parts={partRows(exam)} ready={exam.ready}
      stats={[
        { label: "Submitted", value: number.format(counts.submitted), sub: `${number.format(counts.announced)} announced` },
        { target: "overview", label: "Average", pending: loading, value: average === null ? "—" : `${percent.format(average)}%`, sub: average === null ? null : "Completed marks" },
      ]}
      loaded={!!query.data}
      retry={query.isError ? () => void query.refetch() : undefined}>
      {shares.length > 0 && <ScoreDistribution scores={shares} />}
    </OverviewContent>
  );
}
