
import type { ReactNode } from "react";
import { useFormContext } from "react-hook-form";

import { Field, FieldError, FieldGroup, FieldLabel, FieldSet } from "@/components/ui/field";

import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";

type BasicsValues = { title: string; instructions: string };

/** A labelled rule that splits the basics step into sections. */
export function SectionDivider({ label }: { label: string }) {
  return (
    <div role="separator" aria-label={label} className="mx-auto flex w-[70%] items-center gap-3">
      <Separator className="flex-1" />
      <span className="text-sm text-muted-foreground">{label}</span>
      <Separator className="flex-1" />
    </div>
  );
}

type Props = {
  /** Prefix of the field ids, such as "exam". */
  idPrefix: string;
  /** Scheduling controls, such as a due date. */
  aside?: ReactNode;
  /** Further sections below the details, each introduced by a divider. */
  sections: { label: string; content: ReactNode }[];
};

/** Assessment details sheet with scheduling, instructions and audience. */
export function BasicsStep({ idPrefix, aside, sections }: Props) {
  const { register, formState: { errors } } = useFormContext<BasicsValues>();

  return (
    <div className="flex flex-col gap-8">
      <FieldSet className="gap-5">
        <FieldGroup className="gap-5">
          {aside}
          <Field data-invalid={Boolean(errors.instructions) || undefined}>
            <FieldLabel htmlFor={`${idPrefix}-instructions`}>Instructions<span className="text-muted-foreground">(optional)</span></FieldLabel>
            <Textarea id={`${idPrefix}-instructions`} rows={6} maxLength={10000} {...register("instructions")} />
            <FieldError>{errors.instructions?.message}</FieldError>
          </Field>
        </FieldGroup>
      </FieldSet>
      {sections.map((section) => (
        <div key={section.label} className="flex flex-col gap-8">
          <SectionDivider label={section.label} />
          <FieldSet className="gap-4">{section.content}</FieldSet>
        </div>
      ))}
    </div>
  );
}
