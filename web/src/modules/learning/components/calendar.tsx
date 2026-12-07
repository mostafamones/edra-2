import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { PreferenceHorizontalIcon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { FilterPopover } from "@/components/shared/filter-popover";
import { LateSkeleton } from "@/components/shared/late-skeleton";
import { useSearchParams } from "@/lib/navigation";
import { useAuth } from "@/modules/auth";
import { EventFace, isPast, type FaceEvent, type FaceVariant } from "@/modules/calendar/face";
import { useCalendar } from "@/modules/calendar/use-calendar";
import { CalendarSkeleton, CalendarToolbar, CalendarViews, viewSections } from "@/modules/calendar/views";

import type { StudentEvent } from "../calendar";
import type { LearningCalendarData } from "../server";
import { AcademyFilter } from "./academy-filter";

const SHOWN = [
  { kind: "session", label: "Classes" },
  { kind: "assignment", label: "Assignment dues" },
  { kind: "exam", label: "Exams" },
] as const;
const KIND = { class: "Class", assignment: "Assignment", exam: "Exam" } as const;

const face = (event: StudentEvent): FaceEvent => ({
  title: event.title, kind: event.kind === "class" ? "session" : event.kind, day: event.day, start: event.start, end: event.end, live: event.live,
  deadline: event.kind === "assignment", window: event.kind === "exam" && event.allDay, openOnly: event.kind === "exam" && !event.closesAt,
});

/** The staff calendar's views and saved options over the student's classes, deadlines and exam windows; `load` reads one range for `?academy=`. */
export function LearningCalendar({ load }: { load: (query: Record<string, string>) => Promise<LearningCalendarData> }) {
  const { user } = useAuth();
  const calendar = useCalendar(user?.id, "learn");
  const { view, hidden, timeFormat, today, now, selected, setSelected, range, setView, clock, hourLabel, step, openDay } = calendar;
  const slug = useSearchParams().get("academy") ?? undefined;
  // The server derives the same month grid or week from the anchor and view.
  const query = useQuery({
    queryKey: ["learn", "calendar", slug ?? null, range[0], range.length],
    queryFn: () => load({ date: selected, view: view === "month" ? "month" : "week", ...(slug ? { academy: slug } : {}) }),
    placeholderData: keepPreviousData,
  });
  const loading = query.isPending || query.isPlaceholderData;
  const data = query.data;
  const failures = data?.failures ?? [];
  const mixed = !slug && (data?.academies.length ?? 0) > 1;
  const visible = (data?.events ?? []).filter((event) => !hidden.has(face(event).kind));
  const renderEvent = (event: StudentEvent, variant: FaceVariant, compact = false) => {
    const shown = face(event);
    const meta = variant === "row" ? [KIND[event.kind], mixed ? event.academy.name : null, event.location].filter(Boolean).join(" · ") : event.location || (mixed ? event.academy.name : KIND[event.kind]);
    return <EventFace key={event.id} event={shown} variant={variant} compact={compact} past={isPast(shown, today, now)} format={timeFormat} meta={meta} href={event.href} />;
  };

  return (
    <main className="page-shell">
      <CalendarToolbar view={view} selected={selected} today={today} onView={setView} onStep={step} onToday={() => setSelected(today)}>
        <FilterPopover iconOnly icon={PreferenceHorizontalIcon} label="View options" fields={[]} sections={viewSections(calendar, SHOWN)} />
        {data && <AcademyFilter academies={data.academies} value={slug} />}
      </CalendarToolbar>
      {(query.isError || failures.length > 0) && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 p-4 text-sm">
          <span className="flex-1">{query.isError ? "Couldn’t load the calendar." : `Couldn’t load ${failures.join(", ")}.`}</span>
          <Button size="sm" variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry</Button>
        </div>
      )}
      <div className="relative flex flex-col gap-(--page-section-gap)">
        <LateSkeleton pending={loading} skeleton={<CalendarSkeleton view={view} />} />
        {loading && <span role="status" className="sr-only">Loading calendar</span>}
        {!loading && <CalendarViews view={view} selected={selected} today={today} now={now} range={range} events={visible} failed={query.isError || failures.length > 0}
          allDay={(event) => event.allDay} hourLabel={hourLabel} nowLabel={`Current time ${clock(now)}`}
          onSelect={setSelected} onOpenDay={openDay} renderEvent={renderEvent} />}
      </div>
    </main>
  );
}
