import { useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { GridViewIcon, ListViewIcon, Settings02Icon } from "@hugeicons/core-free-icons";

import { ToggleBadge, ToggleBadgeGroup } from "@/components/shared/toggle-badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { UNIT_STATUSES, type UnitStatus } from "../started";
import type { StudentUnitField } from "@/modules/content/server";

/**
 * Course list view settings. Layout, status and academy/status grouping apply to the data already loaded on the page;
 * unit field filters and field grouping (`fields`, one selected academy only) reload the list.
 */
export function ViewSettings({ layout, statuses, group, fields = [], selected = {}, onLayoutChange, onStatusesChange, onGroupChange, onFieldsChange }: {
  layout?: "grid" | "list";
  statuses: UnitStatus[];
  group: string;
  fields?: StudentUnitField[];
  selected?: Record<string, string[]>;
  onLayoutChange: (value: "grid" | "list") => void;
  onStatusesChange: (value: UnitStatus[]) => void;
  onGroupChange: (value: string) => void;
  onFieldsChange?: (value: Record<string, string[]>) => void;
}) {
  const [isolated, setIsolated] = useState<UnitStatus[] | null>(null);
  const beforeClick = useRef<UnitStatus[]>(statuses);
  const toggle = (status: UnitStatus) => {
    if (isolated) {
      onStatusesChange(isolated);
      setIsolated(null);
      return;
    }
    onStatusesChange(statuses.includes(status) ? statuses.filter((item) => item !== status) : UNIT_STATUSES.filter((item) => statuses.includes(item) || item === status));
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="icon" aria-label="Course view settings"><HugeiconsIcon icon={Settings02Icon} strokeWidth={1.5} aria-hidden="true" /></Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-(--radix-popover-content-available-height) w-56 max-w-[calc(100vw-2rem)] gap-2 overflow-y-auto p-3">
        <p className="font-heading mb-1 text-sm font-semibold">View settings</p>
        {layout && (
          <div role="group" aria-label="Layout" className="grid grid-cols-2 gap-2">
            {([["grid", GridViewIcon, "Grid"], ["list", ListViewIcon, "List"]] as const).map(([value, icon, label]) => (
              <Button key={value} variant={layout === value ? "secondary" : "outline"} aria-pressed={layout === value} className="aspect-square h-auto flex-col gap-1.5"
                onClick={() => onLayoutChange(value)}>
                <HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-6" aria-hidden="true" />
                {label}
              </Button>
            ))}
          </div>
        )}
        <Field orientation="horizontal" className="grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-2">
          <FieldLabel htmlFor="view-group" className="text-xs text-muted-foreground">Group by</FieldLabel>
          <Select value={group} onValueChange={onGroupChange}>
            <SelectTrigger id="view-group" className="h-8 w-full min-w-0 border-transparent bg-muted/60 shadow-none hover:bg-muted dark:bg-muted/40 dark:hover:bg-muted"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">None</SelectItem>
              <SelectItem value="academy">Academy</SelectItem>
              <SelectItem value="status">Status</SelectItem>
              {fields.map((field) => <SelectItem key={field.id} value={field.id}>{field.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Separator />
        <ToggleBadgeGroup legend="Status">
          {UNIT_STATUSES.map((status) => (
            <ToggleBadge key={status} pressed={statuses.includes(status)} className="capitalize"
              onClick={(event) => {
                if (event.detail > 1) return;
                beforeClick.current = [...statuses];
                toggle(status);
              }}
              onDoubleClick={() => {
                setIsolated(beforeClick.current);
                onStatusesChange([status]);
              }}>{status}</ToggleBadge>
          ))}
        </ToggleBadgeGroup>
        {fields.map((field) => {
          const chosen = selected[field.id] ?? [];
          return (
            <div key={field.id} className="contents">
              <Separator />
              <ToggleBadgeGroup legend={field.name}>
                {field.options.map((option) => (
                  <ToggleBadge key={option.id} pressed={chosen.includes(option.id)}
                    onClick={() => onFieldsChange?.({ ...selected, [field.id]: chosen.includes(option.id) ? chosen.filter((id) => id !== option.id) : [...chosen, option.id] })}>{option.name}</ToggleBadge>
                ))}
              </ToggleBadgeGroup>
            </div>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
