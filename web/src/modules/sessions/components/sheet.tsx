import { useState, type ReactNode } from "react";
import Link from "@/components/shared/link";
import { useQuery } from "@tanstack/react-query";
import { IconChevronRight } from "@/components/shared/icons";
import { TabbedSheet, TabbedSheetPanel } from "@/components/shared/tabbed-sheet";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { AcademyEntry } from "@/modules/academies";
import { useCanonicalHref } from "@/modules/navigation";
import { fetchSession, SessionRequestError, sessionQueryKey } from "../queries";
import { SessionBadges, SessionFactList } from "./facts";
import { useSessionName } from "./name";

type Tab = "overview" | "lessons";
const TABS = [{ value: "overview" as const, label: "Overview" }, { value: "lessons" as const, label: "Lessons" }];

/**
 * A session's compact sheet: its facts and attendance summary, and the lessons taught. Recording attendance, ending and
 * archiving stay on the session page, linked here. The caller supplies the other modules' sections, as the page's route does.
 */
export function SessionSheet({ academy, sessionId, opener, onClose, attendance, lessons }: {
  academy: AcademyEntry; sessionId: string; opener?: HTMLElement | null; onClose: () => void; attendance: ReactNode; lessons: ReactNode;
}) {
  const href = useCanonicalHref();
  const [tab, setTab] = useState<Tab>("overview");
  const query = useQuery({
    queryKey: sessionQueryKey(academy.id, sessionId),
    queryFn: ({ signal }) => fetchSession(academy.id, sessionId, signal),
    retry: (count, error) => !(error instanceof SessionRequestError && [400, 403, 404].includes(error.status)) && count < 2,
  });
  const session = query.data;
  const { title } = useSessionName(academy, session);
  const missing = query.error instanceof SessionRequestError && [400, 404].includes(query.error.status);

  return (
    <TabbedSheet title={title ?? "Session"} tabs={TABS} tab={tab} onTabChange={setTab} opener={opener} onOpenChange={(open) => { if (!open) onClose(); }}>
      {!session ? (query.isError
        ? <div className="flex flex-col items-start gap-3 p-6">
          <p role="alert">{missing ? "This session does not exist in this academy." : "Couldn’t load this session."}</p>
          {!missing && <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry</Button>}
        </div>
        : <div role="status" aria-label="Loading session" className="space-y-4 p-6"><Skeleton className="h-10" /><Skeleton className="h-32" /></div>)
        : <>
          <TabbedSheetPanel value="overview" className="flex flex-col gap-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 flex-col gap-1.5">
                <h3 dir="auto" className="min-w-0 break-words font-heading text-lg leading-tight font-semibold">{title}</h3>
                <div className="flex flex-wrap items-center gap-2"><SessionBadges session={session} /></div>
              </div>
              <Button variant="outline" size="sm" asChild>
                <Link href={href(`/app/attendance/${session.id}`)}>Open session<IconChevronRight /></Link>
              </Button>
            </div>
            <section aria-label="Attendance">{attendance}</section>
            <section aria-label="Details" className="-mx-4"><SessionFactList session={session} /></section>
          </TabbedSheetPanel>
          <TabbedSheetPanel value="lessons">{lessons}</TabbedSheetPanel>
        </>}
    </TabbedSheet>
  );
}
