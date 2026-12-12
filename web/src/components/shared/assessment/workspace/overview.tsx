import type { ReactNode } from "react";
import { TrendCards, type TrendStat } from "@/components/shared/student-overview/trend-cards";
import type { RecordLayout } from "./view";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PartsCard, type PartRow } from "./parts";
import { TopStudents, type TopStudent } from "./top";

type Props = {
  parts: PartRow[];
  layout: RecordLayout;
  stats: (Pick<TrendStat, "label" | "value" | "sub" | "pending"> & { target?: "parts" })[];
  students: TopStudent[] | undefined;
  maxScore: string;
  ready: boolean;
  retry?: () => void;
  children: ReactNode;
};

export function OverviewContent({ parts, layout, stats, students, maxScore, ready, retry, children }: Props) {
  const hasScores = ready && !!students?.length;
  return (
    <>
      <div className="grid gap-4 xl:grid-cols-2">
        {layout.identity}
        <TrendCards stats={stats.map(({ target, ...stat }) => ({
          ...stat, tone: "flat", spark: null,
          href: target === "parts" ? "#assessment-parts" : null,
          onClick: target === "parts" ? undefined : layout.showStudents,
        }))} />
      </div>
      {layout.notices}
      {retry && (
        <Alert className="flex items-center justify-between">
          <AlertTitle>{students ? "Couldn’t refresh results" : "Couldn’t load results"}</AlertTitle>
          <Button size="xs" variant="outline" onClick={retry}>Retry</Button>
        </Alert>
      )}
      <div className={hasScores ? "grid items-start gap-4 xl:grid-cols-3" : "min-w-0"}>
        <section id="assessment-parts" aria-label="Parts" tabIndex={-1} className="rise-in min-w-0 scroll-mt-20 space-y-4 [--rise:6] xl:col-span-2">
          <PartsCard parts={parts} />
        </section>
        {hasScores && <div className="rise-in min-w-0 [--rise:7]"><TopStudents students={students} maxScore={maxScore} onViewAll={layout.showStudents} /></div>}
      </div>
      {ready && children}
    </>
  );
}
