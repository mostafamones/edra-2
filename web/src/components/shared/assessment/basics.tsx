import { useState, type ReactNode } from "react";
import { useFormContext, useWatch } from "react-hook-form";
import { IconClock, IconPlus } from "@/components/shared/icons";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";

export function AssessmentDetails({ audience, due, timer }: { audience: ReactNode; due?: ReactNode; timer?: ReactNode }) {
  const { control, register, formState: { errors } } = useFormContext<{ instructions: string; timeLimit: string; dueDate: string; dueTime: string }>();
  const [description, minutes] = useWatch({ control, name: ["instructions", "timeLimit"] });
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-1 sm:col-start-2 sm:row-start-1 sm:justify-end">
        {audience}
        {due}
        {timer && <Popover>
          <PopoverTrigger asChild>
            <Button type="button" size="xs" variant="ghost" className="text-muted-foreground"><IconClock />{minutes ? `${minutes} min` : "Timer"}</Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto">{timer}</PopoverContent>
        </Popover>}
      </div>
      <div className="col-span-full min-w-0">
        {expanded || description || errors.instructions ? (
          <Textarea aria-label="Description" autoFocus={expanded} rows={1} maxLength={timer ? 5000 : 10000}
            className="min-h-6 resize-none rounded-none border-0 bg-transparent px-0 py-0.5 text-muted-foreground shadow-none focus-visible:bg-transparent focus-visible:text-foreground focus-visible:ring-0 md:text-sm dark:bg-transparent"
            {...register("instructions", { onBlur: () => setExpanded(false) })} />
        ) : (
          <Button type="button" size="xs" variant="ghost" className="-ml-2 text-muted-foreground" onClick={() => setExpanded(true)}>
            <IconPlus />Add description
          </Button>
        )}
      </div>
      <FieldError className="col-span-full">{errors.instructions?.message ?? errors.timeLimit?.message ?? errors.dueDate?.message ?? errors.dueTime?.message}</FieldError>
    </>
  );
}
