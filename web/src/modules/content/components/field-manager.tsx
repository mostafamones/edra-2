import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, ArrowDown01Icon, Archive02Icon, Layers01Icon } from "@hugeicons/core-free-icons";

import { newUuid } from "@/lib/uuid";
import { cn } from "@/lib/utils";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { retireUnitField, saveUnitField, unitFieldsKey, useUnitFields } from "../field-actions";
import type { UnitField } from "../fields";

type Target = { fieldId: string; optionId?: string; name: string };

/** The unit field catalog editor: add, rename and retire fields and their options. Render it only for managers. */
export function UnitFieldManager({ academyId }: { academyId: string }) {
  const query = useUnitFields(academyId);
  const cache = useQueryClient();
  const [retiring, setRetiring] = useState<Target | null>(null);
  const fields = (query.data ?? []).filter(field => !field.retired);
  async function run(write: () => Promise<{ ok: true } | { ok: false; message: string }>) {
    try {
      const result = await write();
      if (!result.ok) toast.error(result.message);
      return result.ok;
    } catch {
      toast.error("Could not reach the server. Check your connection and try again.");
      return false;
    } finally {
      // Units show field names, so the catalog and the library both refresh.
      void cache.invalidateQueries({ queryKey: unitFieldsKey(academyId) });
    }
  }
  const save = (target: Target) => run(() => saveUnitField({ academyId, ...target }));
  return (
    <Dialog>
      <Tooltip>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <Button variant="outline" size="icon" aria-label="Manage unit fields"><HugeiconsIcon icon={Layers01Icon} strokeWidth={1.5} aria-hidden="true" /></Button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent>Unit fields</TooltipContent>
      </Tooltip>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader><DialogTitle>Unit fields</DialogTitle></DialogHeader>
        {query.isPending ? <Skeleton className="h-24 w-full" />
          : query.isError ? <p role="alert" className="text-sm text-destructive">Couldn’t load unit fields. <Button variant="link" className="h-auto p-0" onClick={() => void query.refetch()}>Retry</Button></p>
          : fields.length === 0 ? <Empty className="border border-dashed py-6"><EmptyHeader><EmptyTitle>No fields yet</EmptyTitle></EmptyHeader></Empty>
          : <ul className="flex flex-col gap-2">{fields.map(field => <FieldRow key={field.id} field={field} onSave={save} onRetire={setRetiring} />)}</ul>}
        <AddName label="New field" onAdd={name => save({ fieldId: newUuid(), name })} />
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
      </DialogContent>
    </Dialog>
  );
}

function FieldRow({ field, onSave, onRetire }: { field: UnitField; onSave: (target: Target) => Promise<boolean>; onRetire: (target: Target) => void }) {
  const [open, setOpen] = useState(true);
  const options = field.options.filter(option => !option.retired);
  return (
    <li className="rounded-lg border">
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex items-center gap-1 p-1.5">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={open ? `Collapse ${field.name}` : `Expand ${field.name}`}>
              <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={1.5} aria-hidden="true" className={cn("transition-transform motion-reduce:transition-none", !open && "-rotate-90")} />
            </Button>
          </CollapsibleTrigger>
          <NameInput label="Field name" name={field.name} className="font-medium" onRename={name => onSave({ fieldId: field.id, name })} />
          <RetireButton label={`Retire ${field.name}`} onClick={() => onRetire({ fieldId: field.id, name: field.name })} />
        </div>
        <CollapsibleContent className="flex flex-col gap-1 border-t p-1.5 pl-10">
          {options.map(option => (
            <div key={option.id} className="flex items-center gap-1">
              <NameInput label={`${field.name} option`} name={option.name} onRename={name => onSave({ fieldId: field.id, optionId: option.id, name })} />
              <RetireButton label={`Retire ${option.name}`} onClick={() => onRetire({ fieldId: field.id, optionId: option.id, name: option.name })} />
            </div>
          ))}
          <AddName label={`New ${field.name} option`} onAdd={name => onSave({ fieldId: field.id, optionId: newUuid(), name })} />
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

/** Renames on blur or Enter; Escape or a failed save restores the stored name. */
function NameInput({ label, name, className, onRename }: { label: string; name: string; className?: string; onRename: (name: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState(name);
  const [stored, setStored] = useState(name);
  if (stored !== name) { setStored(name); setDraft(name); }
  async function commit() {
    const next = draft.trim();
    if (!next || next === name) { setDraft(name); return; }
    if (!(await onRename(next))) setDraft(name);
  }
  return <Input aria-label={label} dir="auto" maxLength={60} value={draft} className={cn("h-8 min-w-0 flex-1 border-transparent bg-transparent shadow-none hover:bg-muted/50 focus-visible:bg-background", className)}
    onChange={event => setDraft(event.target.value)} onBlur={() => void commit()}
    onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { event.stopPropagation(); setDraft(name); } }} />;
}

function RetireButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={label} onClick={onClick}><HugeiconsIcon icon={Archive02Icon} strokeWidth={1.5} aria-hidden="true" /></Button>
      </TooltipTrigger>
      <TooltipContent>Retire</TooltipContent>
    </Tooltip>
  );
}

function AddName({ label, onAdd }: { label: string; onAdd: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!name.trim() || busy) return;
    setBusy(true);
    if (await onAdd(name.trim())) setName("");
    setBusy(false);
  }
  return (
    <form className="flex items-center gap-1" onSubmit={event => { event.preventDefault(); void add(); }}>
      <Input aria-label={label} placeholder={label} dir="auto" maxLength={60} value={name} disabled={busy} className="h-8 min-w-0 flex-1" onChange={event => setName(event.target.value)} />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="submit" variant="ghost" size="icon-sm" aria-label={`Add ${label.toLowerCase()}`} disabled={busy || !name.trim()}><HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} aria-hidden="true" /></Button>
        </TooltipTrigger>
        <TooltipContent>Add</TooltipContent>
      </Tooltip>
    </form>
  );
}
