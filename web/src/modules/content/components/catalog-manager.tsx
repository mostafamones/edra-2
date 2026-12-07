import { useState, type KeyboardEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Archive02Icon, Layers01Icon, ShapesIcon } from "@hugeicons/core-free-icons";

import { newUuid } from "@/lib/uuid";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { retireLessonField, retireLessonType, saveLessonField, saveLessonType, lessonFieldsKey, lessonTypesKey, useLessonFields, useLessonTypes } from "../field-actions";
import type { CatalogEntry } from "../fields";

type Result = { ok: true } | { ok: false; message: string };

export const CATALOGS = {
  type: {
    title: "Lesson types", one: "type", icon: ShapesIcon, use: useLessonTypes, key: lessonTypesKey,
    save: (academyId: string, id: string, name: string) => saveLessonType({ academyId, typeId: id, name }),
    retire: (academyId: string, id: string) => retireLessonType({ academyId, typeId: id }),
  },
  field: {
    title: "Lesson fields", one: "field", icon: Layers01Icon, use: useLessonFields, key: lessonFieldsKey,
    save: (academyId: string, id: string, name: string) => saveLessonField({ academyId, fieldId: id, name }),
    retire: (academyId: string, id: string) => retireLessonField({ academyId, fieldId: id }),
  },
} as const;

/** One flat lesson catalog (types or fields), a toolbar popover panel laid out like the label editor: add, rename and retire. Render it only for managers. */
export function CatalogManager({ academyId, kind }: { academyId: string; kind: keyof typeof CATALOGS }) {
  const config = CATALOGS[kind];
  const query = config.use(academyId);
  const cache = useQueryClient();
  const [retiring, setRetiring] = useState<CatalogEntry | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const entries = (query.data ?? []).filter(entry => !entry.retired);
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
      void cache.invalidateQueries({ queryKey: config.key(academyId) });
    }
  }
  const save = (id: string, name: string) => run(() => config.save(academyId, id, name));
  return (
    <>
    <div className="flex flex-col gap-3">
      <p className="font-heading text-sm font-semibold">{config.title}</p>
      <AddName label={`New ${config.one}`} onAdd={name => save(newUuid(), name)} />
      {query.isPending ? (
        <div role="status" aria-label={`Loading ${config.title.toLowerCase()}`} className="flex flex-col gap-2"><Skeleton className="h-8" /><Skeleton className="h-8" /></div>
      ) : query.isError ? (
        <div role="alert" className="flex items-center justify-between gap-2 text-sm">
          Couldn’t load {config.title.toLowerCase()}.
          <Button size="sm" variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry</Button>
        </div>
      ) : entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">No {config.one}s yet</p>
      ) : (
        <ul aria-label={config.title} className="-mx-1 flex max-h-72 flex-col gap-1 overflow-y-auto px-1">
          {entries.map(entry => (
            <NameRow key={entry.id} as="li" label={`Name of ${entry.name}`} retire={`Retire ${entry.name}`} name={entry.name}
              onRename={name => save(entry.id, name)} onRetire={() => setRetiring(entry)} />
          ))}
        </ul>
      )}
      {problem && <p role="alert" className="text-xs text-destructive">{problem}</p>}
    </div>
    <AlertDialog open={retiring !== null} onOpenChange={open => { if (!open) setRetiring(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Retire “{retiring?.name}”?</AlertDialogTitle>
          <AlertDialogDescription>Lessons that use it keep it until it is cleared. It can’t be chosen again.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => { if (retiring) void run(() => config.retire(academyId, retiring.id)); }}>Retire</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}

/** Renames on Enter or leaving the input (Escape reverts); a failed save restores the stored name. */
function NameRow({ as: Row = "div", label, retire, name, className, onRename, onRetire }: {
  as?: "div" | "li"; label: string; retire: string; name: string; className?: string; onRename: (name: string) => Promise<boolean>; onRetire: () => void;
}) {
  const [draft, setDraft] = useState(name);
  // Follows the stored name, including when a refused rename is undone.
  const [stored, setStored] = useState(name);
  if (stored !== name) { setStored(name); setDraft(name); }
  async function commit() {
    const next = draft.trim();
    if (!next || next === name) { setDraft(name); return; }
    if (!(await onRename(next))) setDraft(name);
  }
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
    if (event.key === "Escape" && draft !== name) { event.preventDefault(); event.stopPropagation(); setDraft(name); }
  };
  return (
    <Row className="group/row flex items-center gap-0.5">
      <Input variant="line" aria-label={label} dir="auto" maxLength={60} value={draft} className={className}
        onChange={event => setDraft(event.target.value)} onBlur={() => void commit()} onKeyDown={keys} />
      <Tooltip delayDuration={500}>
        <TooltipTrigger asChild>
          {/* Shows on hover or focus (always on touch), like the label editor's delete. */}
          <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 pointer-coarse:opacity-100" aria-label={retire} onClick={onRetire}>
            <HugeiconsIcon icon={Archive02Icon} strokeWidth={1.5} aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Retire</TooltipContent>
      </Tooltip>
    </Row>
  );
}

/** Enter adds the entry; the input gets the name back if the server refuses it. */
function AddName({ label, placeholder = label, onAdd }: { label: string; placeholder?: string; onAdd: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    const next = name.trim();
    if (!next || busy) return;
    setBusy(true);
    if (await onAdd(next)) setName("");
    setBusy(false);
  }
  return (
    <form onSubmit={event => { event.preventDefault(); void add(); }}>
      <Input data-autofocus aria-label={label} placeholder={placeholder} dir="auto" maxLength={60} value={name} readOnly={busy} className="h-8" onChange={event => setName(event.target.value)} />
    </form>
  );
}
