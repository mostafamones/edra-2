import { useEffect, useState } from "react";
import { PreferenceHorizontalIcon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { FilterPopover } from "@/components/shared/filter-popover";
import { ToggleBadge, ToggleBadgeGroup } from "@/components/shared/toggle-badge";
import { academyDateTime } from "@/lib/academy-time";
import { usePathname, useRouter, useSearchParams } from "@/lib/navigation";
import { useTimeFormat } from "@/modules/account";
import { minutes, shiftDay, shiftMonth } from "@/modules/calendar/events";
import { EventFace, isPast, type FaceEvent, type FaceVariant } from "@/modules/calendar/face";
import { clockLabel } from "@/modules/calendar/time";
import { CalendarToolbar, CalendarViews, type CalendarView } from "@/modules/calendar/views";

import type { StudentEvent } from "../calendar";
import type { LearningCalendarData } from "../server";
import { AcademyFilter } from "./academy-filter";

const SHOWN = [
  { kind: "class", label: "Classes" },
  { kind: "assignment", label: "Assignment dues" },
  { kind: "exam", label: "Exams" },
] as const;
const KIND = { class: "Class", assignment: "Assignment", exam: "Exam" } as const;
const wallNow = () => academyDateTime(new Date().toISOString());

/** The staff calendar's month, week and agenda views over the student's classes, deadlines and exam windows, in the account's time format. Key it by `date` and `view`. */
export function LearningCalendar({ data: { scope, date, view, today, days, academies, events, failures } }: { data: LearningCalendarData }) {
  const { format } = useTimeFormat();
  const router = useRouter();
  const params = useSearchParams();
  const pathname = usePathname();
  const [selected, setSelected] = useState(date);
  const [hidden, setHidden] = useState<ReadonlySet<StudentEvent["kind"]>>(new Set());
  const [retrying, setRetrying] = useState(false);
  const [now, setNow] = useState(() => minutes(wallNow().time));
  useEffect(() => { const timer = setInterval(() => setNow(minutes(wallNow().time)), 60_000); return () => clearInterval(timer); }, []);
  // Date and view live in the URL so Back returns to the same period; the academy filter carries across.
  const go = (next: { date?: string | null; view?: CalendarView }) => {
    const query = new URLSearchParams(params);
    if (next.date === null) query.delete("date"); else if (next.date) query.set("date", next.date);
    if (next.view) query.set("view", next.view);
    router.push(query.size ? `${pathname}?${query}` : pathname);
  };
  const mixed = !scope && academies.length > 1;
  const retry = async () => { setRetrying(true); try { await router.refresh(); } finally { setRetrying(false); } };
  const visible = events.filter((event) => !hidden.has(event.kind));
  const face = (event: StudentEvent): FaceEvent => ({
    title: event.title, kind: event.kind === "class" ? "session" : event.kind, day: event.day, start: event.start, end: event.end, live: event.live,
    deadline: event.kind === "assignment", window: event.kind === "exam" && event.allDay, openOnly: event.kind === "exam" && !event.closesAt,
  });
  const renderEvent = (event: StudentEvent, variant: FaceVariant, compact = false) => {
    const shown = face(event);
    const meta = variant === "row" ? [KIND[event.kind], mixed ? event.academy.name : null, event.location].filter(Boolean).join(" · ") : event.location || (mixed ? event.academy.name : KIND[event.kind]);
    return <EventFace key={event.id} event={shown} variant={variant} compact={compact} past={isPast(shown, today, now)} format={format} meta={meta} href={event.href} />;
  };

  return (
    <main className="page-shell">
      <CalendarToolbar view={view} selected={selected} today={today} onView={(next) => go({ date: selected, view: next })}
        onStep={(delta) => go({ date: view === "month" ? shiftMonth(selected, delta) : shiftDay(selected, delta * 7) })} onToday={() => go({ date: null })}>
        <FilterPopover iconOnly icon={PreferenceHorizontalIcon} label="View options" fields={[]} sections={[{ id: "show", active: hidden.size > 0, onReset: () => setHidden(new Set()),
          content: <ToggleBadgeGroup legend="Show">{SHOWN.map((item) => <ToggleBadge key={item.kind} pressed={!hidden.has(item.kind)} onPressedChange={(on) => setHidden((current) => { const next = new Set(current); if (on) next.delete(item.kind); else next.add(item.kind); return next; })}>{item.label}</ToggleBadge>)}</ToggleBadgeGroup> }]} />
        <AcademyFilter academies={academies} value={scope?.slug} query={Object.fromEntries([...params].filter(([key]) => key === "date" || key === "view"))} />
      </CalendarToolbar>
      {failures.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 p-4 text-sm">
          <span className="flex-1">Couldn’t load {failures.join(", ")}.</span>
          <Button size="sm" variant="outline" disabled={retrying} onClick={() => void retry()}>Retry</Button>
        </div>
      )}
      <div className="relative flex flex-col gap-(--page-section-gap)">
        <CalendarViews view={view} selected={selected} today={today} now={now} range={days} events={visible} failed={failures.length > 0}
          allDay={(event) => event.allDay} hourLabel={(hour) => clockLabel(hour * 60, format)} nowLabel={`Current time ${clockLabel(now, format)}`}
          onSelect={setSelected} onOpenDay={(day) => go({ date: day, view: "agenda" })} renderEvent={renderEvent} />
      </div>
    </main>
  );
}
