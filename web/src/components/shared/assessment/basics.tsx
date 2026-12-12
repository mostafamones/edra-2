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
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1">
        {expanded || description || errors.instructions ? (
          <Textarea aria-label="Description" autoFocus={expanded} rows={1} maxLength={timer ? 5000 : 10000}
            className="-ml-2 min-h-8 min-w-48 flex-1 resize-none border-transparent bg-transparent px-2 py-1.5 shadow-none dark:bg-transparent"
            {...register("instructions", { onBlur: () => setExpanded(false) })} />
        ) : (
          <Button type="button" size="sm" variant="ghost" className="-ml-2 text-muted-foreground" onClick={() => setExpanded(true)}>
            <IconPlus />Add description
          </Button>
        )}
        {audience}
        {due}
        {timer && <Popover>
          <PopoverTrigger asChild>
            <Button type="button" size="sm" variant="ghost" className="text-muted-foreground"><IconClock />{minutes ? `${minutes} min` : "Timer"}</Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto">{timer}</PopoverContent>
        </Popover>}
      </div>
      <FieldError>{errors.instructions?.message ?? errors.timeLimit?.message ?? errors.dueDate?.message ?? errors.dueTime?.message}</FieldError>
    </div>
  );
}
