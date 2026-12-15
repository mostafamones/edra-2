import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Calendar03Icon, Location01Icon, Megaphone01Icon, UserGroupIcon, UserMultiple02Icon } from "@hugeicons/core-free-icons";
import Link from "@/components/shared/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AcademyRole } from "@/modules/academies";
import type { TimeFormat } from "@/modules/account";
import { clockLabel } from "./time";
import { useCanonicalHref } from "@/modules/navigation";
import { ACADEMY_TIME_ZONE, canEditSchedule, nameOccurrence, schedulesRootKey } from "@/modules/schedules";
import { clock as clockValue, dateLabel, type CalendarEvent } from "./events";
import { composeHref, useAnnouncementComposer } from "@/modules/announcements";

const START_LEAD = 30;
import { ACCENTS } from "./face";

/** Popover body for one calendar event: status, editable session name, details and the next action. */
export function EventDetails({ event, today, now, past, format, academyId, role, pending, onStart }: {
  event: CalendarEvent; today: string; now: number; past: boolean; format: TimeFormat; academyId: string; role: AcademyRole;
  pending: boolean; onStart: (id: string) => void;
}) {
  const href = useCanonicalHref();
  const composer = useAnnouncementComposer();
  const clock = (value: number) => clockLabel(value, format);
  const fullTime = (value: string) => new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: format === "12h" }).format(new Date(value)).replace(":00 ", " ").replace(/\b(am|pm)\b/, meridiem => meridiem.toUpperCase());
  const route = event.kind === "assignment" ? "assignments" : "exams";
  const status = event.live ? "Live" : event.kind === "session" ? event.recorded ? "Ended" : past ? "Not started" : "Planned"
    : event.deadline ? "Assignment due" : event.window ? `${event.kind} window` : event.kind;
  const day = `${dateLabel(event.day, { weekday: "long" })}, ${dateLabel(event.day, { day: "numeric", month: "short" })}`;
  const hours = event.deadline ? `Due ${clock(event.start)}` : event.openOnly ? `Opens ${clock(event.start)}` : `${clock(event.start)} — ${clock(event.end)}`;
  // A quiet rule separates the date from the time; assessment windows already read as a range.
  const when = event.window && event.opensAt ? `${fullTime(event.opensAt)} — ${event.closesAt ? fullTime(event.closesAt) : "Open-ended"}`
    : <>{day}<span aria-hidden="true" className="mx-2 inline-block h-3 w-px translate-y-px bg-border" />{hours}</>;
  const canName = event.kind === "session" && !!event.scheduleKind && canEditSchedule(role, { kind: event.scheduleKind, archived_at: null });
  const details = [
    { icon: Calendar03Icon, text: when },
    { icon: UserGroupIcon, text: event.audience },
    { icon: Location01Icon, text: event.location },
    { icon: UserMultiple02Icon, text: event.expected !== undefined ? `${event.expected} expected` : null },
  ].filter(item => item.text);

  return <div className="flex flex-col gap-4">
    <div className="flex flex-col gap-1">
      <span className={`flex items-center gap-1.5 text-xs font-medium capitalize ${event.live ? "text-primary" : "text-muted-foreground"}`}>
        <span aria-hidden="true" className={`size-2 rounded-full ${ACCENTS[event.kind]} ${event.live ? "animate-pulse" : ""}`} />{status}
      </span>
      {canName ? <NameField key={`${event.title}:${event.named}`} event={event} academyId={academyId} />
        : <h2 className="text-lg font-semibold leading-snug">{event.title}</h2>}
    </div>
    <ul className="flex flex-col gap-2 text-sm">{details.map((item, index) => <li key={index} className="flex items-start gap-2.5">
      <HugeiconsIcon icon={item.icon} strokeWidth={1.5} className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><span className="min-w-0 tabular-nums">{item.text}</span>
    </li>)}</ul>
    <div className="flex gap-2">
      {event.sessionId ? <Button asChild size="sm" className="flex-1"><Link href={href(`/app/attendance/${event.sessionId}`)}>Open attendance</Link></Button>
        : event.assessmentId ? <Button asChild size="sm" className="flex-1"><Link href={href(`/app/${route}/${event.assessmentId}`)}>Open {event.kind}</Link></Button>
          // Starting opens 30 minutes before the planned time and stays open for a late start that day.
          : event.scheduleId && event.day === today && now >= event.start - START_LEAD ? <Button size="sm" className="flex-1" disabled={pending} onClick={() => onStart(event.scheduleId!)}>{pending ? "Starting…" : "Start session"}</Button> : null}
      {event.scheduleId && <Button asChild size="sm" variant="outline" className="flex-1"><Link href={href("/app/schedules")}>View schedules</Link></Button>}
      {event.kind === "session" && (event.sessionId || (event.scheduleId && !past)) && (
        <Tooltip delayDuration={500}>
          <TooltipTrigger asChild>
            {composer ? (
              <Button size="icon-sm" variant="outline" className="shrink-0" aria-label="Create announcement" disabled={composer.opening}
                onClick={() => composer.open(event.sessionId ? { sessionId: event.sessionId } : { scheduleId: event.scheduleId!, date: event.day, time: clockValue(event.start) })}>
                <HugeiconsIcon icon={Megaphone01Icon} strokeWidth={1.5} aria-hidden="true" />
              </Button>
            ) : (
              <Button asChild size="icon-sm" variant="outline" className="shrink-0">
                <Link aria-label="Create announcement"
                  href={href(composeHref(event.sessionId ? { sessionId: event.sessionId } : { scheduleId: event.scheduleId!, date: event.day, time: clockValue(event.start) }))}>
                  <HugeiconsIcon icon={Megaphone01Icon} strokeWidth={1.5} aria-hidden="true" />
                </Link>
              </Button>
            )}
          </TooltipTrigger>
          <TooltipContent>Create announcement</TooltipContent>
        </Tooltip>
      )}
    </div>
  </div>;
}

/** Inline name for one schedule occurrence; saves on Enter or blur, Escape reverts, empty clears. */
function NameField({ event, academyId }: { event: CalendarEvent; academyId: string }) {
  const queryClient = useQueryClient();
  const saved = event.named ? event.title : "";
  const [value, setValue] = useState(saved);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  async function save() {
    const name = value.trim();
    if (name === saved || saving) return;
    setSaving(true); setError("");
    try {
      const result = await nameOccurrence({ academyId, scheduleId: event.scheduleId!, occursOn: event.occursOn!, name });
      if (!result.ok) { setError(result.message); return; }
      await queryClient.invalidateQueries({ queryKey: schedulesRootKey(academyId) });
    } catch {
      setError("Could not save the name. Check your connection and try again.");
    } finally { setSaving(false); }
  }
  return <div className="flex flex-col gap-1">
    <Input variant="line" aria-label="Session name" aria-invalid={!!error || undefined} maxLength={120} value={value} placeholder={event.scheduleTitle}
      disabled={saving} className="-mx-1 h-auto text-lg font-semibold md:text-lg"
      onChange={change => setValue(change.target.value)} onBlur={() => void save()}
      onKeyDown={key => { if (key.key === "Enter") key.currentTarget.blur(); if (key.key === "Escape") { key.stopPropagation(); setValue(saved); setError(""); } }} />
    {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
  </div>;
}
