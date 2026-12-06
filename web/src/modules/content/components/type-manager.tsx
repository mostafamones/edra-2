import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { ShapesIcon } from "@hugeicons/core-free-icons";

import { newUuid } from "@/lib/uuid";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { retireUnitType, saveUnitType, unitTypesKey, useUnitTypes } from "../field-actions";
import type { UnitType } from "../fields";
import { AddName, NameRow } from "./catalog-rows";

type Result = { ok: true } | { ok: false; message: string };

/** The unit type catalog editor, laid out like the label editor: add, rename and retire types. Render it only for managers. */
export function UnitTypeManager({ academyId }: { academyId: string }) {
  const query = useUnitTypes(academyId);
  const cache = useQueryClient();
  const newType = useRef<HTMLInputElement>(null);
  const [retiring, setRetiring] = useState<UnitType | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const types = (query.data ?? []).filter(type => !type.retired);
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
      void cache.invalidateQueries({ queryKey: unitTypesKey(academyId) });
    }
  }
  const save = (typeId: string, name: string) => run(() => saveUnitType({ academyId, typeId, name }));
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="outline" size="icon" aria-label="Manage unit types"><HugeiconsIcon icon={ShapesIcon} strokeWidth={1.5} aria-hidden="true" /></Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Unit types</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" aria-label="Unit types" className="w-64"
        // Start in the new-type input rather than on a control whose tooltip would take the first Escape.
        onOpenAutoFocus={event => { event.preventDefault(); newType.current?.focus(); }}>
        <div className="flex flex-col gap-3">
          <p className="font-heading text-sm font-semibold">Unit types</p>
          <AddName inputRef={newType} label="New type" onAdd={name => save(newUuid(), name)} />
          {query.isPending ? (
            <div role="status" aria-label="Loading unit types" className="flex flex-col gap-2"><Skeleton className="h-8" /><Skeleton className="h-8" /></div>
          ) : query.isError ? (
            <div role="alert" className="flex items-center justify-between gap-2 text-sm">
              Couldn’t load unit types.
              <Button size="sm" variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry</Button>
            </div>
          ) : types.length === 0 ? (
            <p className="text-sm text-muted-foreground">No types yet</p>
          ) : (
            <ul aria-label="Unit types" className="-mx-1 flex max-h-72 flex-col gap-1 overflow-y-auto px-1">
              {types.map(type => (
                <NameRow key={type.id} as="li" label={`Name of ${type.name}`} retire={`Retire ${type.name}`} name={type.name}
                  onRename={name => save(type.id, name)} onRetire={() => setRetiring(type)} />
              ))}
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
              <AlertDialogAction onClick={() => { if (retiring) void run(() => retireUnitType({ academyId, typeId: retiring.id })); }}>Retire</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </PopoverContent>
    </Popover>
  );
}
