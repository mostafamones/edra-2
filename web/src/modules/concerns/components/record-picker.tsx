import { useState, type ReactNode } from "react";
import { ArrowLeft01Icon, ArrowRight01Icon, File02Icon, Image01Icon, Link01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useConcernLinkCandidates, type ConcernScope } from "../queries";
import { RECORD_KIND_ICONS, RECORD_SEARCH_KINDS, recordFacts, recordKey } from "../records";
import type { ConcernLink, ConcernRecordSearchKind } from "../validation";
import { ConcernFeedback } from "./feedback";

function focusList(element: HTMLDivElement | null) { element?.focus(); }

/**
 * Picks one academy record: a record type, then a search of that type. Shared by the composer (message records),
 * concern settings and creation (`concernId` null). `chosen` records are left out of the results.
 */
export function RecordPicker({ scope, concernId, chosen, onPick, attachments, children }: {
  scope: ConcernScope; concernId: string | null; chosen: ConcernLink[]; onPick: (record: ConcernLink) => void;
  attachments?: { browse: (imagesOnly: boolean) => void; filesFull: boolean; recordsFull: boolean };
  /** The trigger (a PopoverTrigger child). */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [showRecords, setShowRecords] = useState(false);
  const [kind, setKind] = useState<ConcernRecordSearchKind | null>(null);
  const [input, setInput] = useState("");
  const candidates = useConcernLinkCandidates(scope, concernId, open ? kind : null, input);
  const choose = (next: ConcernRecordSearchKind | null) => { setKind(next); setInput(""); };
  const taken = new Set(chosen.map(recordKey));
  const items = (candidates.data ?? []).filter((item) => item.label !== null && !taken.has(recordKey(item)));
  const label = RECORD_SEARCH_KINDS.find((entry) => entry.kind === kind)?.label;
  const close = () => { setOpen(false); setShowRecords(false); choose(null); };
  const menu = attachments && !showRecords;
  const browse = (imagesOnly: boolean) => { close(); attachments?.browse(imagesOnly); };
  return <Popover open={open} onOpenChange={value => value ? setOpen(true) : close()}>
    <PopoverTrigger asChild>{children}</PopoverTrigger>
    <PopoverContent className={`${menu ? "w-52" : "w-80"} max-w-[calc(100vw-2rem)] p-0`} align="end" side={attachments ? "top" : "bottom"}>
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
            <HugeiconsIcon icon={ArrowRight01Icon} className="ms-auto text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
          </CommandItem>
        </CommandList>
      </Command> : kind === null
        ? <Command key="types" label="Record type" tabIndex={0} className="outline-none" ref={focusList}>
            {attachments && <Button type="button" size="sm" variant="ghost" className="self-start" aria-label="Back to attachments" onKeyDown={event => event.stopPropagation()} onClick={() => setShowRecords(false)}>
              <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} aria-hidden="true" />Attach
            </Button>}
            <CommandList>{RECORD_SEARCH_KINDS.map((entry) =>
              <CommandItem key={entry.kind} value={entry.label} onSelect={() => choose(entry.kind)}>
                <HugeiconsIcon icon={entry.kind === "assessment" ? RECORD_KIND_ICONS.assignment : RECORD_KIND_ICONS[entry.kind]} strokeWidth={1.5} aria-hidden="true" />{entry.label}
              </CommandItem>)}</CommandList></Command>
        : <Command key="search" label={`Find ${label}`} shouldFilter={false}>
            <Button type="button" size="sm" variant="ghost" className="self-start" onKeyDown={event => event.stopPropagation()} onClick={() => choose(null)}>
              <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />{label}
            </Button>
            <CommandInput autoFocus aria-label={`Find ${label}`} value={input} onValueChange={setInput} />
            <CommandList>
              {candidates.isError ? <ConcernFeedback retry={() => void candidates.refetch()}>Could not load records</ConcernFeedback>
                : candidates.isLoading ? <ConcernFeedback>Loading…</ConcernFeedback>
                : <CommandEmpty>No records</CommandEmpty>}
              {items.map((item) => <CommandItem key={recordKey(item)} value={recordKey(item)} onSelect={() => { close(); onPick(item); }}>
                <HugeiconsIcon icon={RECORD_KIND_ICONS[item.kind]} strokeWidth={1.5} aria-hidden="true" />
                <span className="min-w-0 flex-1"><span className="block truncate" dir="auto">{item.label}</span>
                  <span className="block truncate text-xs text-muted-foreground" dir="auto">{recordFacts(item)}</span></span>
              </CommandItem>)}
            </CommandList>
          </Command>}
    </PopoverContent>
  </Popover>;
}
