import { useState, type ReactNode } from "react";
import { ArrowLeft01Icon, ArrowRight01Icon, File02Icon, Image01Icon, Link01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useConcernLinkCandidates, type ConcernScope } from "../queries";
import { RECORD_KIND_ICONS, recordFacts, recordKey } from "../records";
import { concernLinkKindSchema, type ConcernLink } from "../validation";
import { ConcernFeedback } from "./feedback";

function focusList(element: HTMLDivElement | null) { element?.focus(); }

type SearchProps = {
  scope: ConcernScope; concernId: string | null; chosen: ConcernLink[]; onPick: (record: ConcernLink) => void;
};

function shortName(record: ConcernLink) {
  return record.label?.trim().split(/\s+/).slice(0, 2).join(" ") ?? "";
}

function RecordSearch({ scope, concernId, chosen, onPick, back }: SearchProps & { back?: () => void }) {
  const [input, setInput] = useState("");
  const search = useConcernLinkCandidates(scope, concernId, input);
  const seen = new Set(chosen.map(recordKey));
  const items: ConcernLink[] = [];
  const names = new Map<string, number>();
  for (const page of search.data?.pages ?? []) {
    for (const record of page.items) {
      const key = recordKey(record);
      if (!record.label || seen.has(key) || !concernLinkKindSchema.safeParse(record.kind).success) continue;
      seen.add(key);
      items.push(record);
      if (record.kind === "student") names.set(shortName(record), (names.get(shortName(record)) ?? 0) + 1);
    }
  }
  const more = () => { if (!search.isFetching && search.hasNextPage) void search.fetchNextPage(); };
  return <Command label="Find records" shouldFilter={false} className="h-auto">
    <div className="flex shrink-0 items-center gap-1 border-b pb-1 [&_[data-slot=command-input-wrapper]]:min-w-0 [&_[data-slot=command-input-wrapper]]:flex-1 [&_[data-slot=command-input-wrapper]]:p-0 [&_[data-slot=command-input-wrapper]]:after:hidden [&_[data-slot=input-group]]:h-8!">
      {back && <Button type="button" size="icon-sm" variant="ghost" aria-label="Back to attachments" onClick={back}
        onKeyDown={event => { if (event.key === "Enter") event.stopPropagation(); }}>
        <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} aria-hidden="true" />
      </Button>}
      <CommandInput autoFocus aria-label="Search records" placeholder="Search records" maxLength={100} value={input} onValueChange={setInput} />
    </div>
    <CommandList key={input.trim()} className="mt-1 max-h-[min(26rem,calc(var(--radix-popover-content-available-height)-3.5rem))] overscroll-contain"
      onWheel={event => event.stopPropagation()} onScroll={event => {
        const list = event.currentTarget;
        if (list.scrollHeight - list.scrollTop - list.clientHeight < 100 && !search.isError) more();
      }}>
      {items.map(item => {
        const student = item.kind === "student";
        const name = student && names.get(shortName(item)) === 1 ? shortName(item) : item.label;
        const facts = [student ? item.info : recordFacts(item), item.groupName, item.archived ? "Archived" : null].filter(Boolean).join(" · ");
        return <CommandItem key={recordKey(item)} value={recordKey(item)} title={item.label ?? undefined}
          className="gap-2.5 rounded-md [&>svg:last-child]:hidden" onSelect={() => onPick(item)}>
          <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
            <HugeiconsIcon icon={RECORD_KIND_ICONS[item.kind]} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1"><span className="block truncate font-medium" dir="auto">{name}</span>
            {facts && <span className="block truncate text-xs text-muted-foreground" dir="auto">{facts}</span>}
          </span>
        </CommandItem>;
      })}
      {search.isError ? <ConcernFeedback retry={() => search.isFetchNextPageError ? more() : void search.refetch()}>Could not load records</ConcernFeedback>
        : search.isPending || search.isFetchingNextPage ? <div role="status" className="p-3 text-center text-sm text-muted-foreground">Loading…</div>
        : search.hasNextPage ? <CommandItem value="more" onSelect={more} className="justify-center [&>svg]:hidden">Load more</CommandItem>
        : !items.length && <div role="status" className="p-4 text-center text-sm text-muted-foreground">No records</div>}
    </CommandList>
  </Command>;
}

/** The composer starts with attachment choices. Settings and creation open search directly. */
export function RecordPicker({ scope, concernId, chosen, onPick, attachments, children }: SearchProps & {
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
            <HugeiconsIcon icon={ArrowRight01Icon} className="ms-auto text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
          </CommandItem>
        </CommandList>
      </Command> : <RecordSearch scope={scope} concernId={concernId} chosen={chosen}
        back={attachments ? () => setShowRecords(false) : undefined} onPick={record => { close(); onPick(record); }} />}
    </PopoverContent>
  </Popover>;
}
