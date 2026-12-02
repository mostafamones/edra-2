import { AlertRetry } from "@/components/shared/alert-retry";

import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { HeaderActions } from "@/components/shared/header-actions";
import { IconAlertCircle as AlertCircle, IconCalendarClock as CalendarClock, IconPlus as Plus, IconSearchOff as SearchX } from "@/components/shared/icons";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { AcademyGate, useAuth } from "@/modules/auth";
import { useSearchParams } from "@/lib/navigation";
import type { AcademyEntry } from "@/modules/academies";
import { groupListQueryKey, loadGroups, loadStructure, structureQueryKey } from "@/modules/groups";
import {
  allGroupsScheduled, buildAudienceLookup, DEFAULT_FILTERS, deriveScheduleList, isFiltering, matchesFilters, type ScheduleFilters,
} from "../derive";
import { canArchiveSchedule, canEditSchedule } from "../permissions";
import { loadSchedules, scheduleListQueryKey, type Schedule, type ScheduleSession, type ScheduleSlot } from "../queries";
import type { ScheduleDraft } from "../validation";
import { ArchiveDialog } from "./archive-dialog";
import { DayRows } from "./day-rows";
import { ScheduleEditSheet } from "./edit-sheet";
import { SchedulesToolbar } from "./toolbar";

type Slots = {
  /** Shown in the app header's actions, such as today's sessions. */
  header?: (academy: AcademyEntry) => ReactNode;
  /** Shown below the schedule lists, such as session history. */
  bottom?: (academy: AcademyEntry) => ReactNode;
};

/** The route composes other modules' sections into the slots, so this module does not import them. */
export function SchedulesPage(slots: Slots) {
  // The gate re-mounts the content per academy, which resets filters, the sheet, and dialogs.
  return <AcademyGate>{(academy) => <SchedulesContent academy={academy} {...slots} />}</AcademyGate>;
}

/** Re-renders every minute so the row calendar follows the academy clock. */
function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function SchedulesContent({ academy, header, bottom }: { academy: AcademyEntry } & Slots) {
  const academyId = academy.id;
  const { user } = useAuth();
  const now = useMinuteClock();
  const [archived, setArchived] = useState(false);
  const [filters, setFilters] = useState<ScheduleFilters>(DEFAULT_FILTERS);
  const [editing, setEditing] = useState<{ schedule: Schedule; slots: ScheduleSlot[]; sessions: ScheduleSession[] } | "new" | { draft: ScheduleDraft } | null>(null);
  // `?create=open` (the Create a schedule command and other modules' links) opens the create sheet.
  const openCreate = useSearchParams().get("create") === "open";
  const [createSeen, setCreateSeen] = useState(false);
  if (openCreate !== createSeen) {
    setCreateSeen(openCreate);
    if (openCreate) setEditing("new");
  }
  const [archiving, setArchiving] = useState<Schedule | null>(null);

  const schedulesQuery = useQuery({
    queryKey: scheduleListQueryKey(academyId, archived),
    queryFn: () => loadSchedules(academyId, { archived }),
  });
  // The row calendar always shows active schedules, whichever list is being browsed.
  const activeQuery = useQuery({ queryKey: scheduleListQueryKey(academyId, false), queryFn: () => loadSchedules(academyId) });
  const structureQuery = useQuery({ queryKey: structureQueryKey(academyId), queryFn: () => loadStructure(academyId) });
  // Audience labels need archived groups too: an archived schedule may point at an archived group.
  const activeGroupsQuery = useQuery({ queryKey: groupListQueryKey(academyId, false), queryFn: () => loadGroups(academyId) });
  const archivedGroupsQuery = useQuery({
    queryKey: groupListQueryKey(academyId, true),
    queryFn: () => loadGroups(academyId, { archived: true }),
  });
  const queries = [schedulesQuery, structureQuery, activeGroupsQuery, archivedGroupsQuery];
  const failed = queries.some((query) => query.isError);
  const retrying = queries.some((query) => query.isFetching);
  const retry = () => { for (const query of queries) if (query.isError) void query.refetch(); };

  const data = schedulesQuery.data && structureQuery.data && activeGroupsQuery.data && archivedGroupsQuery.data
    ? {
      ...schedulesQuery.data,
      ...structureQuery.data,
      lookup: buildAudienceLookup({
        groups: [...activeGroupsQuery.data.groups, ...archivedGroupsQuery.data.groups],
        tracks: structureQuery.data.historicalTracks,
        levelNames: structureQuery.data.levelNames,
      }),
    }
    : undefined;
  const list = data ? deriveScheduleList(data.schedules, data.slots, data.sessions, data.lookup, filters, now) : undefined;

  function actionsFor(schedule: Schedule) {
    const active = activeQuery.data;
    return {
      onEdit: canEditSchedule(academy.role, schedule)
        ? () => setEditing({
          schedule,
          slots: active?.slots.filter((slot) => slot.schedule_id === schedule.id) ?? [],
          sessions: active?.sessions.filter((session) => session.schedule_id === schedule.id) ?? [],
        })
        : undefined,
      onArchive: canArchiveSchedule(academy.role, schedule, user?.id) ? () => setArchiving(schedule) : undefined,
    };
  }

  return (
    <main className="page-shell duration-300 ease-out animate-in fade-in slide-in-from-bottom-2 motion-reduce:animate-none">
      {header && <HeaderActions>{header(academy)}</HeaderActions>}
      <SchedulesToolbar
        onCreate={() => setEditing("new")}
        filters={filters}
        onFiltersChange={setFilters}
        archived={archived}
        onArchivedChange={setArchived}
        levels={structureQuery.data?.levels ?? []}
        levelNames={structureQuery.data?.levelNames ?? {}}
      />
      {data?.year && activeQuery.data && (
        <DayRows
          schedules={activeQuery.data.schedules}
          dimmed={(schedule) => !matchesFilters(schedule, data.lookup, filters)}
          slots={activeQuery.data.slots}
          dates={activeQuery.data.sessions}
          lookup={data.lookup}
          now={now}
          actionsFor={actionsFor}
          // Every group already meets weekly, so a sketched class is most likely an extra one-off.
          onCreate={(draft) => setEditing({ draft: allGroupsScheduled(activeGroupsQuery.data?.groups ?? [], activeQuery.data!.schedules) ? { ...draft, kind: "one_off" } : draft })}
          pending={editing && editing !== "new" && "draft" in editing ? editing.draft : null}
        />
      )}

      {failed && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>{data ? "Couldn’t refresh schedules" : "Couldn’t load schedules"}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            {data ? "Showing the last loaded schedules." : "Check your connection and try again."}
            <AlertRetry onClick={retry} disabled={retrying} source="schedules/components/schedules-page" />
          </AlertDescription>
        </Alert>
      )}

      {!data && !failed && (
        <div role="status" aria-label="Loading schedules" className="overflow-hidden rounded-xl border border-border/60 bg-card/30">
          {/* Mirrors the row calendar: an hour axis, then yesterday, the featured day, and tomorrow. */}
          <div aria-hidden="true" className="h-7 border-b border-border/40" />
          {[["18%", "22%"], ["40%", "16%"], ["28%", "20%"]].map(([start, length], index) => (
            <div key={index} aria-hidden="true" className="grid h-16 grid-cols-[7.5rem_minmax(0,1fr)] border-b border-border/40 last:border-b-0">
              <div className="flex items-center px-3"><Skeleton className="h-4 w-20" /></div>
              <div className="relative"><Skeleton className="absolute inset-y-1 rounded-lg" style={{ left: start, width: length }} /></div>
            </div>
          ))}
        </div>
      )}

      {data && !data.year && (
        <Alert>
          <AlertCircle />
          <AlertTitle>No active academic year</AlertTitle>
          <AlertDescription>Schedules belong to an academic year. Open one for this academy to start scheduling classes.</AlertDescription>
        </Alert>
      )}

      {data?.year && list && (data.schedules.length === 0 ? (
        <Empty className="min-h-64 rounded-xl border border-dashed border-border bg-card/20 py-20">
          <EmptyHeader className="gap-1">
            <EmptyMedia variant="icon"><CalendarClock aria-hidden="true" /></EmptyMedia>
            <EmptyTitle className="text-xl font-semibold">{archived ? "No archived schedules" : "No schedules yet"}</EmptyTitle>
            <EmptyDescription className="leading-[1.4em]">
              {archived
                ? "Schedules you archive this academic year will appear here."
                : "Create a weekly class or a one-off session to plan when students meet."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="w-full flex-row justify-center gap-2">
            {archived
              ? <Button size="sm" variant="outline" onClick={() => setArchived(false)}>View active schedules</Button>
              : <Button size="sm" onClick={() => setEditing("new")}><Plus />Create schedule</Button>}
          </EmptyContent>
        </Empty>
      ) : list.matched === 0 ? (
        <Empty className="min-h-48 rounded-xl border border-dashed border-border py-14">
          <EmptyHeader className="gap-1">
            <EmptyMedia variant="icon"><SearchX aria-hidden="true" /></EmptyMedia>
            <EmptyTitle>No matching schedules</EmptyTitle>
            <EmptyDescription>Clear the filters to see every schedule.</EmptyDescription>
          </EmptyHeader>
          {isFiltering(filters) && (
            <EmptyContent><Button size="sm" variant="outline" onClick={() => setFilters(DEFAULT_FILTERS)}>Clear filters</Button></EmptyContent>
          )}
        </Empty>
      ) : null)}

      {bottom?.(academy)}

      <ScheduleEditSheet academy={academy} editing={editing} onClose={() => setEditing(null)} />
      <ArchiveDialog academyId={academyId} schedule={archiving} onClose={() => setArchiving(null)} />

    </main>
  );
}
