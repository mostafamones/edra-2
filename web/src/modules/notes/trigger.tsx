import { createContext, useContext } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { NoteAddIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { NoteTarget } from "./model";

export const NoteContext = createContext<((target: NoteTarget) => void) | null>(null);
export const useNewNote = () => useContext(NoteContext);

/** Reveal fades the button in while its table row or list item is hovered or focused; touch screens always show it. */
const REVEAL = "opacity-0 transition-opacity focus-visible:opacity-100 data-[state=delayed-open]:opacity-100 data-[state=instant-open]:opacity-100 [li:focus-within_&]:opacity-100 [li:hover_&]:opacity-100 [tr:focus-within_&]:opacity-100 [tr:hover_&]:opacity-100 pointer-coarse:opacity-100";

export function AddNote({ target, compact, name, reveal }: { target: NoteTarget; compact?: boolean; name?: string; reveal?: boolean }) {
  const open = useNewNote();
  if (!open) return null;
  const label = "Add note";
  const button = <Button type="button" size={compact ? "icon-sm" : "sm"} variant="outline" className={reveal ? REVEAL : undefined}
    aria-label={name ? `${label} for ${name}` : label} onClick={event => { event.stopPropagation(); open(target); }}>
    <HugeiconsIcon icon={NoteAddIcon} strokeWidth={1.5} aria-hidden="true" />{!compact && label}
  </Button>;
  return compact ? <Tooltip delayDuration={400}><TooltipTrigger asChild>{button}</TooltipTrigger>
    <TooltipContent>{label}</TooltipContent></Tooltip> : button;
}
