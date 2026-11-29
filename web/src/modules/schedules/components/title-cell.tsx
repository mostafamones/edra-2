import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import type { Schedule } from "../queries";

/** The schedule name with its exceptions badged, and optional secondary lines under it. */
export function TitleCell({ schedule, track, children }: { schedule: Schedule; track?: string; children?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span dir="auto" className="min-w-0 truncate font-medium" title={schedule.title}>{schedule.title}</span>
        {track && <span className="text-xs text-muted-foreground">{track}</span>}
        {!schedule.mandatory && <Badge variant="secondary" className="text-[11px]">Optional</Badge>}
        {schedule.archived_at && <Badge variant="outline" className="text-[11px] text-muted-foreground">Archived</Badge>}
      </div>
      {children}
    </div>
  );
}
