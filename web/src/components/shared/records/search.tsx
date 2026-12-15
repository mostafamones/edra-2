import { useImperativeHandle, useState, type RefObject } from "react";
import type { InfiniteData, UseInfiniteQueryResult } from "@tanstack/react-query";
import { ArrowLeft01Icon, Link01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { RecordIcon } from "./icon";
import { recordFacts, recordKey, type RecordLink, type RecordPage } from "./model";

/** Paged record search results for the current query (debounced by the caller's hook). */
export type RecordResults = UseInfiniteQueryResult<InfiniteData<RecordPage, unknown>, unknown>;
export type RecordKeys = (key: string) => boolean;
/** Concern # queries: the editor owns the query and keeps focus; keys move the highlight. */
type Inline = { keys: RefObject<RecordKeys | null> };

function shortName(record: RecordLink) {
  return record.label?.trim().split(/\s+/).slice(0, 2).join(" ") ?? "";
}

function Feedback({ children, retry }: { children: React.ReactNode; retry?: () => void }) {
  return <Empty className="p-6" role={retry ? "alert" : "status"}>
    <EmptyHeader><EmptyTitle className="text-sm">{children}</EmptyTitle></EmptyHeader>
    {retry && <Button type="button" variant="outline" size="sm" onClick={retry}>Retry</Button>}
  </Empty>;
}

/**
 * Finds academy records to attach. Records already chosen are left out; `linked` records (already on the item) come
 * first with a link mark. In `inline` mode (concern # queries) the editor keeps focus and drives the highlight.
 */
export function RecordSearch({ query: input, onQueryChange, search, chosen, linked = [], linkedLabel, onPick, back, inline }: {
  query: string; onQueryChange?: (query: string) => void; search: RecordResults;
  chosen: { kind: string; id: string }[]; linked?: RecordLink[]; linkedLabel?: string;
  onPick: (record: RecordLink) => void; back?: () => void; inline?: Inline;
}) {
  const [highlight, setHighlight] = useState({ query: "", key: "" });
  const seen = new Set(chosen.map(recordKey));
  const items: RecordLink[] = [];
  const names = new Map<string, number>();
  const results = search.data?.pages.flatMap(page => page.items) ?? [];
  const add = (record: RecordLink) => {
    const key = recordKey(record);
    // Retired kinds can still be linked historically but are never offered again.
    if (!record.label || seen.has(key) || record.kind === "submission" || record.kind === "result") return;
    seen.add(key);
    items.push(record);
    if (record.kind === "student") names.set(shortName(record), (names.get(shortName(record)) ?? 0) + 1);
  };
  // Include linked records even if they're beyond the loaded pages. Prefer search rows for group and archive details.
  const needle = input.trim().toLowerCase();
  const matches = new Map(results.map(record => [recordKey(record), record]));
  for (const record of linked) {
    if (!record.label) continue;
    const match = matches.get(recordKey(record));
    if (match) add(match);
    else if ([record.label, record.level, record.info, record.groupName].filter(Boolean).join(" ").toLowerCase().includes(needle)) add(record);
  }
  const linkedCount = items.length;
  results.forEach(add);
  const more = () => { if (!search.isFetching && search.hasNextPage) void search.fetchNextPage(); };
  // For # queries the editor keeps focus. The paperclip picker uses Command's own input and keyboard handling.
  const index = highlight.query === input ? Math.max(0, items.findIndex(item => recordKey(item) === highlight.key)) : 0;
  const select = (key: string) => setHighlight({ query: input, key });
  useImperativeHandle(inline?.keys, () => key => {
    if (key === "Enter" || key === "Tab") {
      if (items[index]) onPick(items[index]);
      return key === "Enter" || !!items[index];
    }
    if (!items.length || (key !== "ArrowDown" && key !== "ArrowUp")) return false;
    const next = index + (key === "ArrowDown" ? 1 : -1);
    if (next === items.length && search.hasNextPage) more();
    else select(recordKey(items[(next + items.length) % items.length]));
    return true;
  });
  return <Command label="Find records" shouldFilter={false} className="h-auto"
    value={inline ? (items[index] ? recordKey(items[index]) : "") : undefined} onValueChange={inline ? select : undefined}
    onMouseDown={inline ? event => event.preventDefault() : undefined}>
    {!inline && <div className="flex shrink-0 items-center gap-1 border-b pb-1 [&_[data-slot=command-input-wrapper]]:min-w-0 [&_[data-slot=command-input-wrapper]]:flex-1 [&_[data-slot=command-input-wrapper]]:p-0 [&_[data-slot=command-input-wrapper]]:after:hidden [&_[data-slot=input-group]]:h-8!">
      {back && <Button type="button" size="icon-sm" variant="ghost" aria-label="Back to attachments" onClick={back}
        onKeyDown={event => { if (event.key === "Enter") event.stopPropagation(); }}>
        <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} aria-hidden="true" />
      </Button>}
      <CommandInput autoFocus aria-label="Search records" placeholder="Search records" maxLength={100} value={input} onValueChange={onQueryChange} />
    </div>}
    <CommandList key={input.trim()} className="not-first:mt-1 max-h-[min(26rem,calc(var(--radix-popover-content-available-height)-3.5rem))] overscroll-contain"
      onWheel={event => event.stopPropagation()} onScroll={event => {
        const list = event.currentTarget;
        if (list.scrollHeight - list.scrollTop - list.clientHeight < 100 && !search.isError) more();
      }}>
      {items.map((item, position) => {
        const student = item.kind === "student";
        const name = student && names.get(shortName(item)) === 1 ? shortName(item) : item.label;
        const facts = [student ? item.info : recordFacts(item), item.groupName, item.archived ? "Archived" : null].filter(Boolean).join(" · ");
        return <CommandItem key={recordKey(item)} value={recordKey(item)} title={item.label ?? undefined}
          className="gap-2.5 rounded-md [&>svg:last-child]:hidden" onSelect={() => onPick(item)}>
          <RecordIcon record={item} />
          <span className="min-w-0 flex-1"><span className="block truncate font-medium" dir="auto">{name}</span>
            {facts && <span className="block truncate text-xs text-muted-foreground" dir="auto">{facts}</span>}
          </span>
          {position < linkedCount && linkedLabel && <span className="text-muted-foreground" title={linkedLabel}>
            <HugeiconsIcon icon={Link01Icon} strokeWidth={1.5} className="size-3.5" aria-label={linkedLabel} />
          </span>}
        </CommandItem>;
      })}
      {search.isError ? <Feedback retry={() => search.isFetchNextPageError ? more() : void search.refetch()}>Could not load records</Feedback>
        : search.isPending || search.isFetchingNextPage ? <div role="status" className="p-3 text-center text-sm text-muted-foreground">Loading…</div>
        : search.hasNextPage ? <CommandItem value="more" onSelect={more} className="justify-center [&>svg]:hidden">Load more</CommandItem>
        : !items.length && <div role="status" className="p-4 text-center text-sm text-muted-foreground">No records</div>}
    </CommandList>
  </Command>;
}
