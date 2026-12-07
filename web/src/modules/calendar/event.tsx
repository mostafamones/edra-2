import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { AcademyRole } from "@/modules/academies";
import type { TimeFormat } from "@/modules/account";
import { EventDetails } from "./details";
import type { CalendarEvent } from "./events";
import { EventFace, isPast, type FaceVariant } from "./face";

export function EventButton({ event, today, now, format, academyId, role, variant, compact = false, pending, onStart }: {
  event: CalendarEvent; today: string; now: number; format: TimeFormat; academyId: string; role: AcademyRole;
  variant: FaceVariant; compact?: boolean; pending: boolean; onStart: (id: string) => void;
}) {
  const past = isPast(event, today, now);
  const meta = variant === "row"
    ? [event.kind === "session" ? event.named ? event.scheduleTitle : null : event.kind[0].toUpperCase() + event.kind.slice(1), event.audience, event.location].filter(Boolean).join(" · ")
    : event.location || event.audience || event.kind;
  return <Popover>
    <PopoverTrigger asChild><EventFace event={event} variant={variant} compact={compact} past={past} format={format} meta={meta} /></PopoverTrigger>
    <PopoverContent className="w-80 max-w-[calc(100vw-2rem)] p-5" side="right" align="start">
      <EventDetails event={event} today={today} now={now} past={past} format={format} academyId={academyId} role={role} pending={pending} onStart={onStart} />
    </PopoverContent>
  </Popover>;
}
