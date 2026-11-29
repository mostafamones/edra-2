import { Badge } from "@/components/ui/badge";
import type { Schedule } from "../queries";

/** Most common location in a level, shown once in its heading instead of on every row. */
export function usualLocation(schedules: Schedule[]) {
  const counts = new Map<string, number>();
  for (const { location } of schedules) if (location) counts.set(location, (counts.get(location) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** An audience name with the schedule title when it adds something, exceptions badged, and an unusual location. */
export function EntryLabel({ schedule, label, usual }: { schedule: Schedule; label: string; usual: string | null }) {
  const title = schedule.title.trim().toLocaleLowerCase() === label.trim().toLocaleLowerCase() ? null : schedule.title;
  const location = schedule.location && schedule.location !== usual ? schedule.location : null;
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex min-w-0 items-center gap-2">
        <span dir="auto" className="min-w-0 truncate font-medium" title={label}>{label}</span>
        {!schedule.mandatory && <Badge variant="secondary" className="text-[11px]">Optional</Badge>}
        {schedule.archived_at && <Badge variant="outline" className="text-[11px]">Archived</Badge>}
      </div>
      {(title || location) && (
        <span className="truncate text-xs text-muted-foreground">{[title, location].filter(Boolean).join(" · ")}</span>
      )}
    </div>
  );
}

export function LevelHeading({ name, count, location }: { name: string; count: number; location: string | null }) {
  return (
    <h2 className="flex items-baseline gap-2 text-xs font-semibold">
      {name}
      <span className="font-normal text-muted-foreground tabular-nums">{count}{location ? ` · ${location}` : ""}</span>
    </h2>
  );
}
