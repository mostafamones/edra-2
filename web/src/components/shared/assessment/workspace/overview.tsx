import type { ReactNode } from "react";
import { TrendCards, type TrendStat } from "@/components/shared/student-overview/trend-cards";
import type { RecordLayout } from "./view";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { rise } from "@/lib/rise";
import { cn } from "@/lib/utils";
import { PartsCard, type PartRow } from "./parts";

type Props = {
  parts: PartRow[];
  layout: RecordLayout;
  stats: (Pick<TrendStat, "label" | "value" | "sub" | "pending"> & { target?: "overview" })[];
  loaded: boolean;
  ready: boolean;
  retry?: () => void;
  topStudents?: ReactNode;
  children: ReactNode;
};

export function OverviewContent({ parts, layout, stats, loaded, ready, retry, topStudents, children }: Props) {
  return (
    <>
      <div className="grid items-stretch gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
        {layout.identity}
        <div className="rise-in flex min-w-0 flex-col" style={rise(1)}>
          <TrendCards stacked className="h-full" stats={stats.map(({ target, ...stat }) => ({
            ...stat, tone: "flat", spark: null,
            href: null,
            onClick: target === "overview" ? layout.showOverview : () => layout.showStudents(),
          }))} />
        </div>
      </div>
      {layout.notices}
      {retry && (
        <Alert className="rise-in flex items-center justify-between" style={rise(2)}>
          <AlertTitle>{loaded ? "Couldn’t refresh results" : "Couldn’t load results"}</AlertTitle>
          <Button size="xs" variant="outline" onClick={retry}>Retry</Button>
        </Alert>
      )}
      {ready && children && <div className="rise-in flex flex-1 flex-col" style={rise(2)}>{children}</div>}
      <div className={cn("grid items-stretch gap-4", topStudents && "lg:grid-cols-2")}>
        <div className="rise-in flex min-w-0 flex-col" style={rise(3)}>
          <PartsCard parts={parts} onView={layout.showQuestions} />
        </div>
        {topStudents && (
          <div className="rise-in flex min-w-0 flex-col" style={rise(4)}>
            {topStudents}
          </div>
        )}
      </div>
    </>
  );
}
