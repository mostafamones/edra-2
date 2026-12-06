import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Layers01Icon } from "@hugeicons/core-free-icons";

import { newUuid } from "@/lib/uuid";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { retireUnitField, saveUnitField, unitFieldsKey, useUnitFields } from "../field-actions";
import type { UnitField } from "../fields";
import { AddName, NameRow } from "./catalog-rows";

type Target = { fieldId: string; optionId?: string; name: string };
type Result = { ok: true } | { ok: false; message: string };

/** The unit field catalog editor, laid out like the label editor: add, rename and retire fields and their options. Render it only for managers. */
export function UnitFieldManager({ academyId }: { academyId: string }) {
  const query = useUnitFields(academyId);
  const cache = useQueryClient();
  const content = useRef<HTMLDivElement>(null);
  const newField = useRef<HTMLInputElement>(null);
  const [retiring, setRetiring] = useState<Target | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const fields = (query.data ?? []).filter(field => !field.retired);
  async function run(write: () => Promise<Result>) {
    setProblem(null);
    try {
      const result = await write();
      if (!result.ok) setProblem(result.message);
      return result.ok;
    } catch {
      setProblem("Could not reach the server. Check your connection and try again.");
      return false;
    } finally {
      // Units show field names, so the catalog and the library both refresh.
      void cache.invalidateQueries({ queryKey: unitFieldsKey(academyId) });
    }
  }
  const save = (target: Target) => run(() => saveUnitField({ academyId, ...target }));
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="outline" size="icon" aria-label="Manage unit fields"><HugeiconsIcon icon={Layers01Icon} strokeWidth={1.5} aria-hidden="true" /></Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Unit fields</TooltipContent>
      </Tooltip>
      <PopoverContent ref={content} align="end" aria-label="Unit fields" className="w-72"
        // Start in the new-field input rather than on a control whose tooltip would take the first Escape.
        onOpenAutoFocus={event => { event.preventDefault(); newField.current?.focus(); }}>
        <div className="flex flex-col gap-3">
          <p className="font-heading text-sm font-semibold">Unit fields</p>
          <AddName inputRef={newField} label="New field" onAdd={name => save({ fieldId: newUuid(), name })} />
          {query.isPending ? (
            <div role="status" aria-label="Loading unit fields" className="flex flex-col gap-2"><Skeleton className="h-8" /><Skeleton className="h-8" /></div>
          ) : query.isError ? (
            <div role="alert" className="flex items-center justify-between gap-2 text-sm">
              Couldn’t load unit fields.
              <Button size="sm" variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry</Button>
            </div>
          ) : fields.length === 0 ? (
            <p className="text-sm text-muted-foreground">No fields yet</p>
          ) : (
            <ul aria-label="Unit fields" className="-mx-1 flex max-h-80 flex-col gap-3 overflow-y-auto px-1">
              {fields.map(field => <FieldRow key={field.id} field={field} onSave={save} onRetire={setRetiring} />)}
            </ul>
          )}
          {problem && <p role="alert" className="text-xs text-destructive">{problem}</p>}
        </div>
        <AlertDialog open={retiring !== null} onOpenChange={open => { if (!open) setRetiring(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Retire “{retiring?.name}”?</AlertDialogTitle>
              <AlertDialogDescription>Units that use it keep it until it is cleared. It can’t be chosen again.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => { if (retiring) void run(() => retireUnitField({ academyId, fieldId: retiring.fieldId, optionId: retiring.optionId })); }}>Retire</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </PopoverContent>
    </Popover>
  );
}

function FieldRow({ field, onSave, onRetire }: { field: UnitField; onSave: (target: Target) => Promise<boolean>; onRetire: (target: Target) => void }) {
  const options = field.options.filter(option => !option.retired);
  return (
    <li className="flex flex-col gap-1">
      <NameRow label={`Name of ${field.name}`} retire={`Retire ${field.name}`} name={field.name} className="font-medium"
        onRename={name => onSave({ fieldId: field.id, name })} onRetire={() => onRetire({ fieldId: field.id, name: field.name })} />
      <ul aria-label={`${field.name} options`} className="flex flex-col gap-1 ps-4">
        {options.map(option => (
          <NameRow key={option.id} as="li" label={`Name of ${option.name}`} retire={`Retire ${option.name}`} name={option.name}
            onRename={name => onSave({ fieldId: field.id, optionId: option.id, name })} onRetire={() => onRetire({ fieldId: field.id, optionId: option.id, name: option.name })} />
        ))}
        <li><AddName label={`New ${field.name} option`} placeholder="New option" onAdd={name => onSave({ fieldId: field.id, optionId: newUuid(), name })} /></li>
      </ul>
    </li>
  );
}
