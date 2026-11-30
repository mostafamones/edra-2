import type { AcademyEntry } from "@/modules/academies";
import { SessionHistory } from "./history";
import { StartSessionButton } from "./start-button";
import { TodaySessions } from "./today";

type Props = { academy: AcademyEntry; startOpen?: boolean; onStartClose?: () => void };

/** Start session, today's live and upcoming sessions, and session history. */
export function SessionsSection({ academy, startOpen, onStartClose }: Props) {
  return (
    <section aria-labelledby="sessions-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="sessions-heading" className="text-lg font-semibold tracking-tight">Sessions</h2>
        <StartSessionButton academyId={academy.id} defaultOpen={startOpen} onClose={onStartClose} />
      </div>
      <TodaySessions academyId={academy.id} />
      <SessionHistory academy={academy} />
    </section>
  );
}
