import { useState } from "react";
import { Controller, useFormContext } from "react-hook-form";
import { format, parseISO } from "date-fns";
import { IconCalendar } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { AssignmentFormValues } from "../../validation";

/** The advisory due date; the time is always 11:59 PM academy time. Nothing is rejected because of it. */
export function DueFields() {
  const { control, setValue } = useFormContext<AssignmentFormValues>();
  const [open, setOpen] = useState(false);

  return (
      <Controller
        control={control}
        name="dueDate"
        render={({ field }) => {
          const selected = field.value ? parseISO(field.value) : undefined;
          return (
            <Popover open={open} onOpenChange={setOpen}>
              <PopoverTrigger asChild>
                <Button id="assignment-due-date" type="button" size="sm" variant="ghost" aria-label="Due date"
                  className={cn("justify-start font-normal", !selected && "text-muted-foreground")}>
                  <IconCalendar className="text-muted-foreground" />
                  {selected ? format(selected, "MMM d, yyyy") : "Due date"}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-auto p-0">
                <Calendar mode="single" selected={selected} defaultMonth={selected}
                  onSelect={(date) => {
                    if (!date) return;
                    // Work is due at the end of the day.
                    setValue("dueTime", "23:59", { shouldDirty: true });
                    field.onChange(format(date, "yyyy-MM-dd"));
                    setOpen(false);
                  }} />
              </PopoverContent>
            </Popover>
          );
        }}
      />
  );
}
