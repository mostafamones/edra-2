import { useState } from "react";
import { IconHistory } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { AcademyEntry } from "@/modules/academies";
import { SessionHistory } from "./history";
import { StartSessionButton } from "./start-button";
import { TodaySessions } from "./today";

type Props = { academy: AcademyEntry; startOpen?: boolean; onStartClose?: () => void };

/** Today's live and upcoming sessions with a card to start any other, and session history behind a toggle. */
export function SessionsSection({ academy, startOpen, onStartClose }: Props) {
  const [showHistory, setShowHistory] = useState(false);
  return (
    <Collapsible asChild open={showHistory} onOpenChange={setShowHistory}>
    <section aria-labelledby="sessions-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="sessions-heading" className="text-xl font-semibold tracking-tight">Sessions</h2>
          <p className="text-sm text-muted-foreground">Today’s classes and attendance.</p>
        </div>
        <CollapsibleTrigger asChild>
          <Button variant="outline"><IconHistory />{showHistory ? "Hide history" : "Show history"}</Button>
        </CollapsibleTrigger>
      </div>
      <TodaySessions academyId={academy.id}>
        <StartSessionButton academyId={academy.id} defaultOpen={startOpen} onClose={onStartClose} />
      </TodaySessions>
      <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down motion-reduce:animate-none">
        <SessionHistory academy={academy} />
      </CollapsibleContent>
    </section>
    </Collapsible>
  );
}
