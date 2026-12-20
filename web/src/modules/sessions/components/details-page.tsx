import { AcademicNotes, useNewNote } from "@/modules/notes";
import { useEffect, useState, type ReactNode } from "react";
import Link from "@/components/shared/link";
import { useQuery } from "@tanstack/react-query";
import { IconAlertCircle, IconArchive, IconArchiveOff, IconArrowLeft, IconPlayerStop, IconQuestionMark } from "@/components/shared/icons";

import { useBreadcrumbTitle } from "@/components/shared/breadcrumb-title";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import type { AcademyEntry } from "@/modules/academies";
import { AcademyGate } from "@/modules/auth";
import { useCanonicalHref } from "@/modules/navigation";
import { useAnnouncementComposer } from "@/modules/announcements";
import { HugeiconsIcon } from "@hugeicons/react";
import { Megaphone01Icon, MoreHorizontalIcon, NoteAddIcon } from "@hugeicons/core-free-icons";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { fetchSession, SessionRequestError, sessionQueryKey } from "../queries";
import type { SessionDetail } from "../types";
import { ArchiveSessionDialog } from "./archive-dialog";
import { EndSessionDialog } from "./end-dialog";
import { SessionBadges, SessionFacts } from "./facts";
import { SessionName, useSessionName } from "./name";
import { formatClock, formatDayMonth, formatMoment, startedByLabel } from "./format";

/** Refreshes so a session ended on another device stops looking live here. */
const DETAIL_REFRESH_MS = 30_000;

/** `/app/attendance/<id>`: the session's headline facts, with its attendance section underneath. */
export function SessionDetailsPage({ id, attendance, content }: { id: string; attendance: ReactNode; content?: ReactNode }) {
  return <AcademyGate>{(academy) => <DetailsContent academy={academy} sessionId={id} attendance={attendance} content={content} />}</AcademyGate>;
}

function DetailsContent({ academy, sessionId, attendance, content }: { academy: AcademyEntry; sessionId: string; attendance: ReactNode; content?: ReactNode }) {
  const href = useCanonicalHref();
  const query = useQuery({
    queryKey: sessionQueryKey(academy.id, sessionId),
    queryFn: ({ signal }) => fetchSession(academy.id, sessionId, signal),
    refetchInterval: (current) => current.state.data?.state === "live" ? DETAIL_REFRESH_MS : false,
    retry: (count, error) => !(error instanceof SessionRequestError && [400, 403, 404].includes(error.status)) && count < 2,
  });
  const { title } = useSessionName(academy, query.data);
  useBreadcrumbTitle(query.data ? `${formatDayMonth(query.data.startedAt)} - ${title}` : "Session", { label: "Sessions", href: href("/app/schedules") }, !query.data);

  const missing = query.error instanceof SessionRequestError && [400, 404].includes(query.error.status);

  return (
    <main className="page-shell">
      {query.isPending && (
        <div role="status" aria-label="Loading session" className="flex flex-col gap-4">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
      )}

      {missing && (
        <Empty className="min-h-64 rounded-xl border border-dashed border-border py-20">
          <EmptyHeader className="gap-1">
            <EmptyMedia variant="icon"><IconQuestionMark aria-hidden="true" /></EmptyMedia>
            <EmptyTitle className="text-xl font-semibold">Session not found</EmptyTitle>
            <EmptyDescription>This session does not exist in this academy.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" variant="outline" asChild><Link href={href("/app/schedules")}><IconArrowLeft />Back to sessions</Link></Button>
          </EmptyContent>
        </Empty>
      )}

      {query.isError && !missing && (
        <Alert variant="destructive">
          <IconAlertCircle />
          <AlertTitle>{query.data ? "Couldn’t refresh this session" : "Couldn’t load this session"}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            {query.data ? "Showing the last loaded details." : "Check your connection and try again."}
            <Button variant="outline" size="sm" onClick={() => void query.refetch()} disabled={query.isFetching}>
              {query.isFetching ? "Retrying…" : "Retry"}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {query.data && <Details academy={academy} session={query.data} />}
      {query.data && content}
      {query.data && attendance}
    </main>
  );
}

/** Why an archived session looks the way it does, and who archived or restored it. */
function ArchivedNotice({ session }: { session: SessionDetail }) {
  return (
    <Alert>
      <IconArchive />
      <AlertTitle>Archived · not counted</AlertTitle>
      <AlertDescription className="flex flex-col gap-1">
        <span>
          Archived {session.sessionArchivedAt ? formatMoment(session.sessionArchivedAt) : ""} by {startedByLabel(session.sessionArchivedByName)}.
          Its roster and attendance are kept for reference but don’t count toward attendance totals, and attendance is read-only.
        </span>
        {session.archiveNote && <span>Note: {session.archiveNote}</span>}
      </AlertDescription>
    </Alert>
  );
}

function Details({ academy, session }: { academy: AcademyEntry; session: SessionDetail }) {
  const academyId = academy.id;
  const composer = useAnnouncementComposer();
  const [ending, setEnding] = useState(false);
  const [changing, setChanging] = useState(false);
  const live = session.state === "live";
  const archived = session.sessionArchivedAt !== null;
  const canArchive = session.permittedActions.archive;
  const modifier = useModifierHeld();
  const endAndArchive = live && canArchive && modifier;
  const newNote = useNewNote();
  const canNote = Boolean(newNote) && !archived && session.yearOpen;
  const announce = !archived && composer ? composer : null;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <SessionName academy={academy} session={session} />
          <div className="flex flex-wrap items-center gap-2">
            <SessionBadges session={session} />
            <span className="text-sm text-muted-foreground tabular-nums">
              {live ? `Closes ${formatClock(session.autoEndAt)}` : session.endedAt ? `Ended ${formatClock(session.endedAt)}` : null}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SessionFacts session={session} />
          {live && (
            <Button
              variant="outline"
              className="text-destructive"
              onClick={(event) => (canArchive && (event.metaKey || event.ctrlKey) ? setChanging : setEnding)(true)}
            >
              {endAndArchive ? <><IconArchive />End and archive</> : <><IconPlayerStop />End session</>}
            </Button>
          )}
          <AcademicNotes variant="popover" outline source={{ kind: "session", academyId, id: session.id }}
            addTarget={!archived && session.yearOpen ? { session: { id: session.id, title: session.scheduleTitle, startedAt: session.startedAt } } : undefined} />
          {(canNote || announce || (!live && canArchive) || session.permittedActions.restore) && (
            <DropdownMenu>
              <Tooltip delayDuration={500}>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" aria-label="More actions">
                      <HugeiconsIcon icon={MoreHorizontalIcon} strokeWidth={1.5} aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent>More actions</TooltipContent>
              </Tooltip>
              <DropdownMenuContent align="end" className="w-52">
                {canNote && (
                  <DropdownMenuItem onSelect={() => newNote!({ session: { id: session.id, title: session.scheduleTitle, startedAt: session.startedAt } })}>
                    <HugeiconsIcon icon={NoteAddIcon} strokeWidth={1.5} aria-hidden="true" />Add note
                  </DropdownMenuItem>
                )}
                {announce && (
                  <DropdownMenuItem disabled={announce.opening} onSelect={() => announce.open({ sessionId: session.id })}>
                    <HugeiconsIcon icon={Megaphone01Icon} strokeWidth={1.5} aria-hidden="true" />Create announcement
                  </DropdownMenuItem>
                )}
                {(canNote || announce) && ((!live && canArchive) || session.permittedActions.restore) && <DropdownMenuSeparator />}
                {!live && canArchive && (
                  <DropdownMenuItem onSelect={() => setChanging(true)}><IconArchive />Archive</DropdownMenuItem>
                )}
                {session.permittedActions.restore && (
                  <DropdownMenuItem onSelect={() => setChanging(true)}><IconArchiveOff />Restore</DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {archived && <ArchivedNotice session={session} />}


      <EndSessionDialog
        academyId={academyId}
        sessionId={session.id}
        title={session.scheduleTitle}
        open={ending}
        onClose={() => setEnding(false)}
      />
      {(session.permittedActions.archive || session.permittedActions.restore) && (
        <ArchiveSessionDialog
          academyId={academyId}
          sessionId={session.id}
          mode={archived ? "restore" : "archive"}
          open={changing}
          onClose={() => setChanging(false)}
        />
      )}
    </>
  );
}

/** Whether Cmd (or Ctrl) is held, so the live End button can offer End and archive. */
function useModifierHeld() {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const update = (event: KeyboardEvent) => setHeld(event.metaKey || event.ctrlKey);
    const release = () => setHeld(false);
    window.addEventListener("keydown", update);
    window.addEventListener("keyup", update);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", update);
      window.removeEventListener("keyup", update);
      window.removeEventListener("blur", release);
    };
  }, []);
  return held;
}
