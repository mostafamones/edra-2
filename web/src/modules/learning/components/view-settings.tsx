import { useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, GridViewIcon, ListViewIcon, PreferenceHorizontalIcon } from "@hugeicons/core-free-icons";

import { ToggleBadge, ToggleBadgeGroup } from "@/components/shared/toggle-badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UNIT_STATUSES, type UnitStatus } from "../started";
import type { StudentUnitField } from "@/modules/content/server";

const SELECT = "h-8 w-full min-w-0 border-transparent bg-muted/60 shadow-none hover:bg-muted dark:bg-muted/40 dark:hover:bg-muted";

/**
 * Course list view options. Layout, status and academy/status grouping apply to the data already loaded on the page;
 * unit field filters and field grouping (`fields`, one selected academy only) reload the list.
 */
export function ViewSettings({ layout, statuses, group, fields = [], selected = {}, onLayoutChange, onStatusesChange, onGroupChange, onFieldsChange, onReset }: {
  layout?: "grid" | "list";
  statuses: UnitStatus[];
  group: string;
  fields?: StudentUnitField[];
  selected?: Record<string, string[]>;
  onLayoutChange?: (value: "grid" | "list") => void;
  onStatusesChange: (value: UnitStatus[]) => void;
  onGroupChange: (value: string) => void;
  onFieldsChange?: (value: Record<string, string[]>) => void;
  onReset?: () => void;
}) {
  const [isolated, setIsolated] = useState<UnitStatus[] | null>(null);
  const beforeClick = useRef<UnitStatus[]>(statuses);
  const changed = group !== "none" || statuses.length !== UNIT_STATUSES.length || Object.keys(selected).length > 0;
  const toggle = (status: UnitStatus) => {
    if (isolated) {
      onStatusesChange(isolated);
      setIsolated(null);
      return;
    }
    onStatusesChange(statuses.includes(status) ? statuses.filter((item) => item !== status) : UNIT_STATUSES.filter((item) => statuses.includes(item) || item === status));
  };
  const reset = () => {
    setIsolated(null);
    if (onReset) {
      onReset();
    } else {
      onGroupChange("none");
      onStatusesChange([...UNIT_STATUSES]);
    }
  };

  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="outline" size="icon" className="relative" aria-label={changed ? "View options, changed" : "Course view settings"}>
              <HugeiconsIcon icon={PreferenceHorizontalIcon} strokeWidth={1.5} aria-hidden="true" />
              {changed && <span aria-hidden="true" className="absolute -top-1 -right-1 z-1 size-2.5 rounded-full bg-primary" />}
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>View options</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="max-h-(--radix-popover-content-available-height) w-72 max-w-[calc(100vw-2rem)] gap-3 overflow-y-auto">
        <div className="mb-1 flex min-h-7 items-center justify-between">
          <p className="font-heading text-sm font-semibold">View options</p>
          {changed && (
            <Button variant="ghost" size="sm" className="-mr-2 h-7 text-muted-foreground"
              onClick={(event) => {
                // Keep focus inside the popover once the Reset button disappears.
                event.currentTarget.closest<HTMLElement>("[data-slot=popover-content]")?.focus();
                reset();
              }}>
              <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" />Reset
            </Button>
          )}
        </div>
        {layout && onLayoutChange && (
          <div role="group" aria-label="Layout" className="grid grid-cols-2 gap-2">
            {([["grid", GridViewIcon, "Grid"], ["list", ListViewIcon, "List"]] as const).map(([value, icon, label]) => (
              <Button key={value} variant={layout === value ? "secondary" : "outline"} size="sm" aria-pressed={layout === value} className="gap-1.5"
                onClick={() => onLayoutChange(value)}>
                <HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-4" aria-hidden="true" />
                {label}
              </Button>
            ))}
          </div>
        )}
        <Field orientation="horizontal" className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-3">
          <FieldLabel htmlFor="view-group" className="text-xs text-muted-foreground">Group by</FieldLabel>
          <Select value={group} onValueChange={onGroupChange}>
            <SelectTrigger id="view-group" className={SELECT}><SelectValue /></SelectTrigger>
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
