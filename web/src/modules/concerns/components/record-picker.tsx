import { useState, type ReactNode } from "react";
import { ArrowRight01Icon, File02Icon, Image01Icon, Link01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Command, CommandItem, CommandList, CommandShortcut } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RecordSearch, type SearchProps } from "./record-search";

function focusList(element: HTMLDivElement | null) { element?.focus(); }

/** The composer starts with attachment choices. Settings and creation open search directly. */
export function RecordPicker({ scope, concernId, chosen, linked, onPick, attachments, children }: SearchProps & {
  attachments?: { browse: (imagesOnly: boolean) => void; filesFull: boolean; recordsFull: boolean };
  /** The trigger (a PopoverTrigger child). */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [showRecords, setShowRecords] = useState(false);
  const close = () => { setOpen(false); setShowRecords(false); };
  const menu = attachments && !showRecords;
  const browse = (imagesOnly: boolean) => { close(); attachments?.browse(imagesOnly); };
  return <Popover open={open} onOpenChange={value => value ? setOpen(true) : close()}>
    <PopoverTrigger asChild>{children}</PopoverTrigger>
    <PopoverContent className={`${menu ? "w-52" : "w-96"} max-w-[calc(100vw-2rem)] p-0`} align="end" side={attachments ? "top" : "bottom"}>
      {menu ? <Command ref={focusList} key="attachments" label="Attach" tabIndex={0} className="outline-none">
        <CommandList>
          <CommandItem disabled={attachments.filesFull} onSelect={() => browse(true)}>
            <HugeiconsIcon icon={Image01Icon} strokeWidth={1.5} aria-hidden="true" />Photos
          </CommandItem>
          <CommandItem disabled={attachments.filesFull} onSelect={() => browse(false)}>
            <HugeiconsIcon icon={File02Icon} strokeWidth={1.5} aria-hidden="true" />Files
          </CommandItem>
          <CommandItem disabled={attachments.recordsFull} onSelect={() => setShowRecords(true)}>
            <HugeiconsIcon icon={Link01Icon} strokeWidth={1.5} aria-hidden="true" />Edra record
            <CommandShortcut><HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} aria-hidden="true" /></CommandShortcut>
          </CommandItem>
        </CommandList>
      </Command> : <RecordSearch scope={scope} concernId={concernId} linked={linked} chosen={chosen}
        back={attachments ? () => setShowRecords(false) : undefined} onPick={record => { close(); onPick(record); }} />}
    </PopoverContent>
  </Popover>;
}
