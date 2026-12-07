import { useRef, useState } from "react";
import { toast } from "sonner";
import { Command, CommandGroup, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command";
import { copyText } from "@/lib/clipboard";
import { toDomesticPhone, type StudentIndexRow } from "@/modules/students";
import { Hints } from "./hints";

type Props = {
  student: StudentIndexRow;
  onOpen: () => void;
  /** Present only when the caller may change groups. */
  onChangeGroup?: () => void;
  onAccess?: () => void;
  onSuspend?: () => void;
  onRestore?: () => void;
  onBack: () => void;
};

/** Secondary actions for one student result (→ from the result list). */
export function StudentActions({ student, onOpen, onChangeGroup, onAccess, onSuspend, onRestore, onBack }: Props) {
  // The clipboard fallback selects a field inside the dialog, where focus is trapped.
  const box = useRef<HTMLDivElement>(null);
  const [highlight, setHighlight] = useState("open");
  async function copy(label: string, phone: string, target: HTMLElement) {
    try { await copyText(toDomesticPhone(phone), target); toast.success(`${label} copied`); }
    catch { toast.error(`Couldn’t copy the ${label.toLowerCase()}.`); }
  }
  const run: Record<string, () => void> = {
    open: onOpen,
    "copy-phone": () => void copy("Student phone", student.phone, box.current ?? document.body),
    "copy-parent": () => void copy("Parent phone", student.parentPhone, box.current ?? document.body),
    ...(onChangeGroup ? { group: onChangeGroup } : {}),
    ...(onAccess ? { access: onAccess } : {}),
    ...(onSuspend ? { suspend: onSuspend } : {}),
    ...(onRestore ? { restore: onRestore } : {}),
  };
  return <Command label={`Actions for ${student.name}`} value={highlight} onValueChange={setHighlight} className="rounded-t-none!"
    onKeyDown={event => { if (event.key === "ArrowLeft" || event.key === "Backspace") { event.preventDefault(); onBack(); } }}>
    <div ref={box} className="px-4 pb-2">
      <p dir="auto" className="truncate font-medium">{student.name}</p>
      <p dir="auto" className="truncate text-xs text-muted-foreground">{[student.placement, student.archived ? "Archived" : ""].filter(Boolean).join(" · ")}</p>
    </div>
    {/* The list must hold focus for cmdk's keyboard handling, since there is no input in this view. */}
    <CommandList className="max-h-[50dvh] outline-none" tabIndex={0} ref={element => element?.focus()}>
      <CommandGroup>
        <CommandItem value="open" onSelect={onOpen} className="min-h-10 cursor-pointer px-3"><span className="flex-1">Open student</span><CommandShortcut className="tracking-normal">↵</CommandShortcut></CommandItem>
        <CommandItem value="copy-phone" onSelect={run["copy-phone"]} className="min-h-10 cursor-pointer gap-3 px-3">
          <span className="flex-1">Copy student phone</span><span className="text-xs tabular-nums text-muted-foreground" dir="ltr">{toDomesticPhone(student.phone)}</span>
        </CommandItem>
        <CommandItem value="copy-parent" onSelect={run["copy-parent"]} className="min-h-10 cursor-pointer gap-3 px-3">
          <span className="flex-1">Copy parent phone</span><span className="text-xs tabular-nums text-muted-foreground" dir="ltr">{toDomesticPhone(student.parentPhone)}</span>
        </CommandItem>
        {onChangeGroup && !student.archived && <CommandItem value="group" onSelect={onChangeGroup} className="min-h-10 cursor-pointer px-3">Change group</CommandItem>}
        {onAccess && !student.archived && <CommandItem value="access" onSelect={onAccess} className="min-h-10 cursor-pointer px-3">Grant or revoke lesson access</CommandItem>}
        {onSuspend && !student.archived && <CommandItem value="suspend" onSelect={onSuspend} className="min-h-10 cursor-pointer px-3">Suspend online access</CommandItem>}
        {onRestore && !student.archived && <CommandItem value="restore" onSelect={onRestore} className="min-h-10 cursor-pointer px-3">Restore online access</CommandItem>}
      </CommandGroup>
    </CommandList>
    <Hints items={[{ keys: "↵", label: "Run", onClick: () => run[highlight]?.() }, { keys: "←", label: "Back", onClick: onBack }]} />
  </Command>;
}
