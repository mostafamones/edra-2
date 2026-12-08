import type { ReactNode } from "react";
import { IconArchive, IconClockPlay, IconListDetails, IconMapPin, IconUser, IconUsersGroup, type Icon } from "@/components/shared/icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { StaffPreview } from "@/modules/staff";
import type { SessionDetail } from "../types";
import { formatClock, formatMoment, startedByLabel } from "./format";

function Fact({ icon: Icon, label, value, note }: { icon: Icon; label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="flex gap-3 px-4 py-2.5">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="text-sm font-medium break-words">{value}</dd>
        {note ? <dd className="text-xs text-muted-foreground">{note}</dd> : null}
      </div>
    </div>
  );
}

/** The session's start, audience, location and starter, plus its archive history. */
export function SessionFactList({ session }: { session: SessionDetail }) {
  const live = session.state === "live";
  const closing = live
    ? `Closes automatically at ${formatClock(session.autoEndAt)}`
    : session.endedAt
      ? `Ended ${formatClock(session.endedAt)} · ${session.endReason === "auto" ? "closed automatically" : `by ${startedByLabel(session.endedByName)}`}`
      : undefined;
  return (
    <>
      <dl className="divide-y pt-1">
        <Fact icon={IconClockPlay} label="Started" value={formatMoment(session.startedAt)} note={closing} />
        <Fact
          icon={IconUsersGroup}
          label="Audience"
          value={session.audience === "group"
            ? session.groupName ?? "Group"
            : [session.levelName ?? session.levelId, session.audience === "program" ? session.trackName : null].filter(Boolean).join(" · ")}
          note={`${session.roster.length} ${session.roster.length === 1 ? "student" : "students"}`}
        />
        <Fact icon={IconMapPin} label="Location" value={session.location ?? "Not set"} />
        <Fact icon={IconUser} label="Started by" value={<StaffPreview userId={session.startedBy} name={startedByLabel(session.startedByName)} className="text-foreground" />} />
      </dl>
      {session.archiveEvents.length > 0 && (
        <ol aria-label="Archive history" className="flex flex-col gap-1 border-t px-4 py-3 text-xs text-muted-foreground">
          {session.archiveEvents.map((event, index) => (
            <li key={`${event.occurredAt}-${index}`}>
              {event.action === "archived" ? (event.endedLive ? "Ended and archived" : "Archived") : "Restored"} by {startedByLabel(event.actorName)}, {formatMoment(event.occurredAt)}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

/** State, archival, attendance kind and schedule kind. */
export function SessionBadges({ session }: { session: SessionDetail }) {
  return (
    <>
      {session.state === "live" ? <Badge>Live</Badge> : <Badge variant="destructive">Ended</Badge>}
      {session.sessionArchivedAt !== null && <Badge variant="outline"><IconArchive aria-hidden="true" />Archived</Badge>}
      <Badge variant="secondary">{session.mandatory ? "Mandatory" : "Optional"}</Badge>
      <Badge variant="secondary">{session.scheduleKind === "one_off" ? "One-off" : "Weekly"}</Badge>
    </>
  );
}

/** The fact list behind one Details button. */
export function SessionFacts({ session }: { session: SessionDetail }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline"><IconListDetails />Details</Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <SessionFactList session={session} />
      </PopoverContent>
    </Popover>
  );
}
