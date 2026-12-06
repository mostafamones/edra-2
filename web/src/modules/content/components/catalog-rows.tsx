import { useState, type KeyboardEvent, type RefObject } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Archive02Icon } from "@hugeicons/core-free-icons";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Renames on Enter or leaving the input (Escape reverts); a failed save restores the stored name. */
export function NameRow({ as: Row = "div", label, retire, name, className, onRename, onRetire }: {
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
      <Input aria-label={label} dir="auto" maxLength={60} value={draft} className={cn("h-8", className)}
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
export function AddName({ inputRef, label, placeholder = label, onAdd }: { inputRef?: RefObject<HTMLInputElement | null>; label: string; placeholder?: string; onAdd: (name: string) => Promise<boolean> }) {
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
      <Input ref={inputRef} aria-label={label} placeholder={placeholder} dir="auto" maxLength={60} value={name} readOnly={busy} className="h-8" onChange={event => setName(event.target.value)} />
    </form>
  );
}
