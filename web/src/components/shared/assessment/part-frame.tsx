
import { useContext, type ReactNode } from "react";
import { useFormContext, useWatch, type FieldValues } from "react-hook-form";
import { OutlineContext } from "./outline";
import { IconChevronDown } from "@/components/shared/icons";
import { MarksInput } from "./parts/marks";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Props = {
  index: number;
  pager?: boolean;
  /** Title and instructions become read-only. */
  locked?: boolean;
  /** The part-type control, shown beside the title. */
  type: ReactNode;
  /** Extra controls at the top of the advanced options, above the instructions. */
  advanced?: ReactNode;
  children: ReactNode;
};

type PartErrors = { title?: { message?: string }; instructions?: { message?: string } } | undefined;

/** Part settings stay off the writing surface. */
export function PartFrame({ index, locked, type, advanced, children, pager }: Props) {
  const { control, register, formState: { errors } } = useFormContext<FieldValues>();
  const part = useWatch({ control, name: `parts.${index}` });
  const error = (errors.parts as PartErrors[] | undefined)?.[index];
  const outline = useContext(OutlineContext);
  const current = Math.min(outline?.question ?? 0, (part?.questions?.length ?? 0) - 1);
  const Frame = pager ? Card : "div";
  return (
    <Frame className={pager ? "min-w-0 gap-3 p-4 sm:p-5" : "flex min-w-0 flex-col gap-3"}>
      <div className="flex min-h-8 flex-wrap items-center gap-2">
        <Dialog open={outline?.settingsOpen} onOpenChange={outline?.setSettingsOpen}>
          <DialogTrigger asChild>
            <Button type="button" size="sm" className="-ml-2 min-w-0 max-w-[55%]" variant="ghost" aria-label="Part settings">
              <span className="truncate">{part?.title || `Part ${index + 1}`}</span><IconChevronDown className="size-3 text-muted-foreground" />
            </Button>
          </DialogTrigger>
          <DialogContent aria-describedby={undefined} className="max-h-[85svh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader><DialogTitle>Part settings</DialogTitle></DialogHeader>
            <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
              <Field data-invalid={Boolean(error?.title) || undefined}>
                <FieldLabel htmlFor="part-title">Part title</FieldLabel>
                <Input id="part-title" maxLength={200} readOnly={locked} {...register(`parts.${index}.title`)} />
                <FieldError>{error?.title?.message}</FieldError>
              </Field>
              {type}
            </div>
            {advanced}
            <Field>
              <FieldLabel htmlFor="part-instructions">Instructions</FieldLabel>
              <Textarea id="part-instructions" rows={3} maxLength={5000} readOnly={locked} {...register(`parts.${index}.instructions`)} />
              <FieldError>{error?.instructions?.message}</FieldError>
            </Field>
          </DialogContent>
        </Dialog>
        {pager && current >= 0 && <>
          <span className="text-sm text-muted-foreground">/ &nbsp;Q{current + 1}</span>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-xs text-muted-foreground sm:inline">Marks</span>
            <MarksInput key={current} partIndex={index} index={current} noun="question" small disabled={locked} />
          </div>
        </>}
      </div>
      <FieldError>{error?.title?.message ?? error?.instructions?.message}</FieldError>
      {children}
    </Frame>
  );
}
