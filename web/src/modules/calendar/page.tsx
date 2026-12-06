import { PreferenceHorizontalIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { FilterPopover } from "@/components/shared/filter-popover";
import { LateSkeleton } from "@/components/shared/late-skeleton";
import { AcademyGate, useAuth } from "@/modules/auth";
import type { AcademyEntry } from "@/modules/academies";
import { useStartSession } from "@/modules/sessions";
import type { CalendarEvent } from "./events";
import { EventButton } from "./event";
import type { FaceVariant } from "./face";
import { CalendarSkeleton, CalendarToolbar, CalendarViews, viewSections } from "./views";
import { useCalendar } from "./use-calendar";
import { useCalendarEvents } from "./use-events";

const SHOWN = [
  { kind: "session", label: "Sessions" },
  { kind: "assignment", label: "Assignment dues" },
  { kind: "exam", label: "Exams" },
] as const;

export function StaffCalendarPage() {
  return <AcademyGate>{academy => <CalendarContent key={academy.id} academy={academy} />}</AcademyGate>;
}

function CalendarContent({ academy }: { academy: AcademyEntry }) {
  const { user } = useAuth();
  const calendar = useCalendar(user?.id, academy.id);
  const { options: { level, track, group }, view, hidden, timeFormat, today, now, selected, setSelected, range, setView, setLevel, setTrack, setGroup, clock, hourLabel, step, openDay } = calendar;
  const { events, failures, loading, year, structure, groups, archivedGroups, assessments, live, history } = useCalendarEvents(academy.id, range, today);
  const { start, pendingId } = useStartSession(academy.id);
  const visible = events.filter(event => !hidden.has(event.kind)
    && (level === "all" || event.levelIds.includes(level)) && (track === "all" || event.trackIds?.includes(track)) && (group === "all" || event.groupIds?.includes(group)));
  const renderEvent = (event: CalendarEvent, variant: FaceVariant, compact = false) => <EventButton key={event.id} event={event} variant={variant} compact={compact} format={timeFormat} now={now} academyId={academy.id} role={academy.role} today={today} pending={pendingId !== null} onStart={id => void start(id)} />;

  return <main className="page-shell">
    <CalendarToolbar view={view} selected={selected} today={today} onView={setView} onStep={step} onToday={() => setSelected(today)}>
      <FilterPopover iconOnly icon={PreferenceHorizontalIcon} label="View options" sections={viewSections(calendar, SHOWN)} fields={[
        { id: "grade", label: "Grade", value: level, defaultValue: "all", onChange: value => { setLevel(value); setTrack("all"); setGroup("all"); }, options: [{ value: "all", label: "All grades" }, ...(structure.data?.historicalLevels.map(item => ({ value: item.level_id, label: structure.data.levelNames[item.level_id] ?? item.level_id })) ?? [])] },
        { id: "track", label: "Track", value: track, defaultValue: "all", onChange: value => { setTrack(value); setGroup("all"); }, options: [{ value: "all", label: "All tracks" }, ...(structure.data?.historicalTracks.filter(item => level === "all" || item.level_id === level).map(item => ({ value: item.id, label: item.name })) ?? [])] },
        { id: "group", label: "Group", value: group, defaultValue: "all", onChange: setGroup, options: [{ value: "all", label: "All groups" }, ...[...(groups.data?.groups ?? []), ...(archivedGroups.data?.groups ?? [])].filter(item => (level === "all" || item.level_id === level) && (track === "all" || item.track_id === track)).map(item => ({ value: item.id, label: item.name }))] },
      ]} />
    </CalendarToolbar>
    {failures.length > 0 && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 p-4 text-sm"><span>Couldn’t refresh {failures.map(query => query === assessments ? "assessments" : query === live || query === history ? "sessions" : "schedules").filter((name, index, names) => names.indexOf(name) === index).join(" and ")}. Calendar may be incomplete.</span><Button size="sm" variant="outline" onClick={() => failures.forEach(query => void query.refetch())}>Retry</Button></div>}
    <div className="relative flex flex-col gap-(--page-section-gap)">
    <LateSkeleton pending={loading} skeleton={<CalendarSkeleton view={view} />} />
    {loading && <span role="status" className="sr-only">Loading calendar</span>}
    {!loading && !year && <div className="rounded-xl bg-card p-8 text-center">No open academic year</div>}
    {!loading && year && <>
      <CalendarViews view={view} selected={selected} today={today} now={now} range={range} events={visible} failed={failures.length > 0}
        allDay={event => event.deadline || !!event.window} hourLabel={hourLabel} nowLabel={`Current time ${clock(now)}`}
        onSelect={setSelected} onOpenDay={openDay} renderEvent={renderEvent} />
    </>}
    </div>
  </main>;
}
