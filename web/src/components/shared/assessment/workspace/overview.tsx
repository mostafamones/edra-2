import type { ReactNode } from "react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PartsCard, type PartRow } from "./parts";
import { TopStudents, type TopStudent } from "./top";

type Props = {
  parts: PartRow[];
  instructions: string;
  students: TopStudent[] | undefined;
  maxScore: string;
  ready: boolean;
  onViewStudents: () => void;
  retry?: () => void;
  children: ReactNode;
};

export function OverviewContent({ parts, instructions, students, maxScore, ready, onViewStudents, retry, children }: Props) {
  const hasScores = ready && !!students?.length;
  return (
    <>
      {retry && (
        <Alert className="flex items-center justify-between">
          <AlertTitle>{students ? "Couldn’t refresh results" : "Couldn’t load results"}</AlertTitle>
          <Button size="xs" variant="outline" onClick={retry}>Retry</Button>
        </Alert>
      )}
      {instructions && <p className="text-sm whitespace-pre-wrap text-muted-foreground wrap-anywhere">{instructions}</p>}
      <div className={hasScores ? "grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(18rem,2fr)]" : "min-w-0"}>
        <PartsCard parts={parts} />
        {hasScores && <TopStudents students={students} maxScore={maxScore} onViewAll={onViewStudents} />}
      </div>
      {ready && children}
    </>
  );
}
