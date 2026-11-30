import { useState } from "react";
import { IconHistory } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import type { AcademyEntry } from "@/modules/academies";
import { SessionHistory } from "./history";
import { StartSessionButton } from "./start-button";
import { TodaySessions } from "./today";

type Props = { academy: AcademyEntry; startOpen?: boolean; onStartClose?: () => void };

/** Today's live and upcoming sessions with a card to start any other, and session history behind a toggle. */
export function SessionsSection({ academy, startOpen, onStartClose }: Props) {
  const [showHistory, setShowHistory] = useState(false);
  return (
    <section aria-labelledby="sessions-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="sessions-heading" className="text-xl font-semibold tracking-tight">Sessions</h2>
          <p className="text-sm text-muted-foreground">Today’s classes and attendance.</p>
        </div>
        <Button variant="outline" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>
          <IconHistory />{showHistory ? "Hide history" : "Show history"}
        </Button>
      </div>
      <TodaySessions academyId={academy.id}>
        <StartSessionButton academyId={academy.id} defaultOpen={startOpen} onClose={onStartClose} />
      </TodaySessions>
      {showHistory && <SessionHistory academy={academy} />}
    </section>
  );
}
