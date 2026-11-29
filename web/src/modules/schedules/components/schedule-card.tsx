import type { ReactNode } from "react";
import { IconMapPin } from "@/components/shared/icons";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Schedule, ScheduleSlot } from "../queries";
import { formatTimeRange, WEEK_ORDER, weekdayName } from "../time";
import { RowActions, type ScheduleActions } from "./row-actions";

/** Sunday-first boxes, filled on class days; a filled box shows that day's times on hover or focus. */
export function WeekDays({ slots }: { slots: ScheduleSlot[] }) {
  const times = new Map<number, string[]>();
  for (const slot of slots) times.set(slot.weekday, [...(times.get(slot.weekday) ?? []), formatTimeRange(slot.starts_at, slot.ends_at)]);
  return (
    <>
      <div className="flex gap-1">
        {WEEK_ORDER.map((day) => {
          const own = times.get(day);
          const letter = weekdayName(day)[0];
          if (!own) return <span key={day} aria-hidden="true" className="grid size-6 place-items-center rounded-md text-[11px] text-muted-foreground/50">{letter}</span>;
          return (
            <Tooltip key={day} delayDuration={400}>
              <TooltipTrigger asChild>
                <span
                  role="img"
                  tabIndex={0}
                  aria-label={`${weekdayName(day)} ${own.join(", ")}`}
                  className="grid size-6 cursor-default place-items-center rounded-md bg-primary/15 text-[11px] font-semibold text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {letter}
                </span>
              </TooltipTrigger>
              <TooltipContent className="tabular-nums">{weekdayName(day)} · {own.join(", ")}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>
      {/* Touch screens have no hover, so narrow widths list the times too. */}
      <p className="text-xs text-muted-foreground tabular-nums sm:hidden">
        {WEEK_ORDER.filter((day) => times.has(day)).map((day) => `${weekdayName(day).slice(0, 3)} ${times.get(day)!.join(", ")}`).join(" · ")}
      </p>
    </>
  );
}

type Props = ScheduleActions & {
  schedule: Schedule;
  /** The audience inside its level: group, track, or "Whole level". */
  label: string;
  sublabel?: string;
  /** When the class is held: day boxes, or a date and time. */
  children: ReactNode;
};

/** One schedule, named by its audience; the schedule title shows only when it says something more. */
export function ScheduleCard({ schedule, label, sublabel, children, onEdit, onArchive }: Props) {
  const title = schedule.title.trim().toLocaleLowerCase() === label.trim().toLocaleLowerCase() ? null : schedule.title;
  return (
    <Card size="sm" className={`gap-2.5 px-3.5 ${schedule.archived_at ? "opacity-60" : ""}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h3 dir="auto" className="min-w-0 truncate font-medium" title={label}>{label}</h3>
            {sublabel && <span className="text-xs text-muted-foreground">{sublabel}</span>}
            {!schedule.mandatory && <Badge variant="secondary" className="text-[11px]">Optional</Badge>}
            {schedule.archived_at && <Badge variant="outline" className="text-[11px]">Archived</Badge>}
          </div>
          {title && <p dir="auto" className="truncate text-xs text-muted-foreground" title={title}>{title}</p>}
        </div>
        <div className="-mt-1 -mr-1.5"><RowActions title={schedule.title} onEdit={onEdit} onArchive={onArchive} /></div>
      </div>
      <div className="flex flex-col gap-1">{children}</div>
      {schedule.location && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <IconMapPin className="size-3.5" aria-hidden="true" /><span className="truncate">{schedule.location}</span>
        </p>
      )}
    </Card>
  );
}
