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
import { STATUS_LABELS, LESSON_STATUSES, type ListStatus } from "../started";
import type { StudentLessonField } from "@/modules/content/server";

const SELECT = "h-8 w-full min-w-0 border-transparent bg-muted/60 shadow-none hover:bg-muted dark:bg-muted/40 dark:hover:bg-muted";

/**
 * Course list view options. Layout, status and academy/status grouping apply to the data already loaded on the page;
 * lesson field filters and field grouping (`fields`, one selected academy only) reload the list.
 */
export function ViewSettings({ layout, statuses, options = LESSON_STATUSES, group, fields = [], selected = [], onLayoutChange, onStatusesChange, onGroupChange, onFieldsChange, onReset }: {
  layout?: "grid" | "list";
  statuses: ListStatus[];
  /** The statuses offered, in order; My courses offers progress, Discover purchase. */
  options?: readonly ListStatus[];
  group: string;
  fields?: StudentLessonField[];
  selected?: string[];
  onLayoutChange?: (value: "grid" | "list") => void;
  onStatusesChange: (value: ListStatus[]) => void;
  onGroupChange: (value: string) => void;
  onFieldsChange?: (value: string[]) => void;
  onReset?: () => void;
}) {
  const [isolated, setIsolated] = useState<ListStatus[] | null>(null);
  const beforeClick = useRef<ListStatus[]>(statuses);
  const changed = group !== "none" || statuses.length !== options.length || selected.length > 0;
  const toggle = (status: ListStatus) => {
    if (isolated) {
      onStatusesChange(isolated);
      setIsolated(null);
      return;
    }
    onStatusesChange(statuses.includes(status) ? statuses.filter((item) => item !== status) : options.filter((item) => statuses.includes(item) || item === status));
  };
  const reset = () => {
    setIsolated(null);
    if (onReset) {
      onReset();
    } else {
      onGroupChange("none");
      onStatusesChange([...options]);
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
              {fields.length > 0 && <SelectItem value="field">Field</SelectItem>}
            </SelectContent>
          </Select>
        </Field>
        <Separator />
        <ToggleBadgeGroup legend="Status">
          {options.map((status) => (
            <ToggleBadge key={status} pressed={statuses.includes(status)}
              onClick={(event) => {
                if (event.detail > 1) return;
                beforeClick.current = [...statuses];
                toggle(status);
              }}
              onDoubleClick={() => {
                setIsolated(beforeClick.current);
                onStatusesChange([status]);
              }}>{STATUS_LABELS[status]}</ToggleBadge>
          ))}
        </ToggleBadgeGroup>
        {fields.length > 0 && (
          <>
            <Separator />
            <ToggleBadgeGroup legend="Field">
              {fields.map((field) => (
                <ToggleBadge key={field.id} pressed={selected.includes(field.id)}
                  onClick={() => onFieldsChange?.(selected.includes(field.id) ? selected.filter((id) => id !== field.id) : [...selected, field.id])}>{field.name}</ToggleBadge>
              ))}
            </ToggleBadgeGroup>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
