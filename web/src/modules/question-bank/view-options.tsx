import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, GridViewIcon, LeftToRightListBulletIcon, PreferenceHorizontalIcon } from "@hugeicons/core-free-icons";
import { Segmented } from "@/components/shared/segmented";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { GroupBy, ViewLayout } from "./question-list";

export type GroupPreference = "auto" | GroupBy;

const SELECT = "h-8 w-full min-w-0 border-transparent bg-muted/60 shadow-none hover:bg-muted dark:bg-muted/40 dark:hover:bg-muted";

/** View layout (List/Cards) and local grouping options, matching Assessments' ViewOptions popover. */
export function BankViewOptions({
  layout,
  onLayout,
  groupPref,
  effectiveGroupBy,
  onGroupPref,
}: {
  layout: ViewLayout;
  onLayout: (layout: ViewLayout) => void;
  groupPref: GroupPreference;
  effectiveGroupBy: GroupBy;
  onGroupPref: (pref: GroupPreference) => void;
}) {
  const changed = groupPref !== "auto";
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="outline" size="icon" className="relative" aria-label={changed ? "View options, changed" : "View options"}>
              <HugeiconsIcon icon={PreferenceHorizontalIcon} strokeWidth={1.5} />
              {changed && <span aria-hidden="true" className="absolute -top-1 -right-1 z-1 size-2.5 rounded-full bg-primary" />}
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>View options</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-72 gap-3">
        <div className="mb-1 flex min-h-7 items-center justify-between">
          <p className="font-heading text-sm font-semibold">View options</p>
          {changed && (
            <Button variant="ghost" size="sm" className="-mr-2 h-7 text-muted-foreground"
              onClick={event => {
                // Keep focus inside the popover as Reset unmounts.
                event.currentTarget.closest<HTMLElement>("[data-slot=popover-content]")?.focus();
                onGroupPref("auto");
              }}>
              <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} />Reset
            </Button>
          )}
        </div>
        <Segmented fill label="View" value={layout} onChange={onLayout} options={[
          { value: "list", label: <><HugeiconsIcon icon={LeftToRightListBulletIcon} strokeWidth={1.5} className="mr-1.5 size-4" aria-hidden="true" />List</> },
          { value: "cards", label: <><HugeiconsIcon icon={GridViewIcon} strokeWidth={1.5} className="mr-1.5 size-4" aria-hidden="true" />Cards</> },
        ]} />
        <FieldGroup className="gap-2">
          <Field orientation="horizontal" className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-3">
            <FieldLabel htmlFor="qb-view-group" className="text-xs text-muted-foreground">Group by</FieldLabel>
            <Select value={groupPref} onValueChange={value => onGroupPref(value as GroupPreference)}>
              <SelectTrigger id="qb-view-group" className={SELECT}><SelectValue /></SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="auto">Auto ({effectiveGroupBy === "page" ? "Page" : "Document"})</SelectItem>
                <SelectItem value="document">Document</SelectItem>
                <SelectItem value="page">Source page</SelectItem>
                <SelectItem value="topic">Topic</SelectItem>
                <SelectItem value="status">Answer status</SelectItem>
                <SelectItem value="none">No grouping</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </FieldGroup>
      </PopoverContent>
    </Popover>
  );
}
