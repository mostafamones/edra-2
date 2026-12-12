
import type { ReactNode } from "react";
import { useFormContext, useWatch, type FieldValues } from "react-hook-form";
import { IconChevronDown } from "@/components/shared/icons";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Props = {
  index: number;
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
export function PartFrame({ index, locked, type, advanced, children }: Props) {
  const { control, register, formState: { errors } } = useFormContext<FieldValues>();
  const part = useWatch({ control, name: `parts.${index}` });
  const error = (errors.parts as PartErrors[] | undefined)?.[index];
  const format = part?.responseMode === "typed" || part?.kind === "written_work" ? "Essay · Typed response"
    : part?.responseMode === "upload" ? "Essay · File upload"
    : part?.kind === "file_upload" ? "File upload only"
    : part?.kind === "answer_sheet" ? "Answer key"
    : part?.kind === "legacy" ? "Marks" : "Multiple choice";
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex h-10 items-center justify-between gap-2">
        <Dialog>
          <DialogTrigger asChild>
            <Button type="button" className="min-w-0" variant="ghost" aria-label="Part settings">
              <span className="truncate">{part?.title || `Part ${index + 1}`}</span><IconChevronDown />
            </Button>
          </DialogTrigger>
          <DialogContent aria-describedby={undefined} className="max-h-[85svh] overflow-y-auto sm:max-w-xl">
            <DialogHeader><DialogTitle>Part settings</DialogTitle></DialogHeader>
            <Field data-invalid={Boolean(error?.title) || undefined}>
              <FieldLabel htmlFor="part-title">Part title</FieldLabel>
              <Input id="part-title" maxLength={200} readOnly={locked} {...register(`parts.${index}.title`)} />
              <FieldError>{error?.title?.message}</FieldError>
            </Field>
            {type}
            {advanced}
            <Field>
              <FieldLabel htmlFor="part-instructions">Instructions</FieldLabel>
              <Textarea id="part-instructions" rows={3} maxLength={5000} readOnly={locked} {...register(`parts.${index}.instructions`)} />
              <FieldError>{error?.instructions?.message}</FieldError>
            </Field>
          </DialogContent>
        </Dialog>
        <span className="shrink-0 text-xs text-muted-foreground">{format}</span>
      </div>
      <FieldError>{error?.title?.message ?? error?.instructions?.message}</FieldError>
      {children}
    </div>
  );
}
