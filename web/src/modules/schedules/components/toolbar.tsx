import type { Dispatch, SetStateAction } from "react";
import { IconPlus as Plus } from "@/components/shared/icons";

import { FilterPopover } from "@/components/shared/filter-popover";
import { Button } from "@/components/ui/button";
import type { Level } from "@/modules/groups";
import { ALL, type ScheduleFilters } from "../derive";

type Props = {
  filters: ScheduleFilters;
  onFiltersChange: Dispatch<SetStateAction<ScheduleFilters>>;
  archived: boolean;
  onArchivedChange: (archived: boolean) => void;
  levels: Level[];
  levelNames: Record<string, string>;
  onCreate: () => void;
};

/** The page title on the left; the Filter panel (status, level, attendance) and Create schedule on the right. */
export function SchedulesToolbar({ filters, onFiltersChange, archived, onArchivedChange, levels, levelNames, onCreate }: Props) {
  // Updater form: Reset changes several fields in one go, and each must build on the previous one.
  const set = (change: Partial<ScheduleFilters>) => onFiltersChange((current) => ({ ...current, ...change }));
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Schedules</h1>
        <p className="text-sm text-muted-foreground">When your classes meet.</p>
      </div>
      <div className="flex gap-2 sm:ml-auto">
      <FilterPopover iconOnly fields={[
          {
            id: "status", label: "Status", value: archived ? "archived" : "active", defaultValue: "active", toggleLabel: "Show archived",
            options: [{ value: "active", label: "Active" }, { value: "archived", label: "Archived" }],
            onChange: (value) => onArchivedChange(value === "archived"),
          },
          {
            id: "level", label: "Level", value: filters.level, defaultValue: ALL,
            options: [{ value: ALL, label: "All levels" }, ...levels.map((level) => ({ value: level.level_id, label: levelNames[level.level_id] ?? level.level_id }))],
            onChange: (level) => set({ level }),
          },
          {
            id: "attendance", label: "Attendance", value: filters.attendance, defaultValue: ALL,
            options: [{ value: ALL, label: "All attendance" }, { value: "mandatory", label: "Mandatory" }, { value: "optional", label: "Optional" }],
            onChange: (attendance) => set({ attendance: attendance as ScheduleFilters["attendance"] }),
          },
        ]}/>
        <Button className="flex-1 sm:flex-none" onClick={onCreate}><Plus />Create schedule</Button>
      </div>
    </div>
  );
}
