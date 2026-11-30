import { useState } from "react";
import { IconHistory } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { FloatingSheet, FloatingSheetContent, FloatingSheetHeader, FloatingSheetTitle } from "@/components/ui/floating-sheet";
import type { AcademyEntry } from "@/modules/academies";
import { SessionHistory } from "./history";
import { StartSessionButton } from "./start-button";
import { TodaySessions } from "./today";

type Props = { academy: AcademyEntry; startOpen?: boolean; onStartClose?: () => void };

/** Today's live and upcoming sessions with a card to start any other, and session history in a floating sheet. */
export function SessionsSection({ academy, startOpen, onStartClose }: Props) {
  const [showHistory, setShowHistory] = useState(false);
  return (
    <section aria-labelledby="sessions-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="sessions-heading" className="text-xl font-semibold tracking-tight">Sessions</h2>
        <Button variant="outline" onClick={() => setShowHistory(true)}><IconHistory />History</Button>
      </div>
      <TodaySessions academyId={academy.id}>
        <StartSessionButton academyId={academy.id} defaultOpen={startOpen} onClose={onStartClose} />
      </TodaySessions>
      <FloatingSheet open={showHistory} onOpenChange={setShowHistory}>
        <FloatingSheetContent className="w-5xl max-w-[calc(100vw-2rem)] gap-0" aria-describedby={undefined}>
          <FloatingSheetHeader className="shrink-0 border-b px-6 py-5 pr-16">
            <FloatingSheetTitle className="text-xl">Session History</FloatingSheetTitle>
          </FloatingSheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            <SessionHistory academy={academy} />
          </div>
        </FloatingSheetContent>
      </FloatingSheet>
    </section>
  );
}
