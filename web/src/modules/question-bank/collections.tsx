import { useState, type ComponentProps, type ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon, ArrowDown01Icon, BookOpen01Icon, FolderLibraryIcon, Layers01Icon,
  PencilEdit01Icon, Search01Icon, SearchRemoveIcon, Tag01Icon,
} from "@hugeicons/core-free-icons";
import { QueryContent } from "@/components/shared/query-content";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { BankCollection, BankCollections } from "./bank-contract";
import { CollectionDialog } from "./collection-dialog";
import { collectionLabel, type BankScope } from "./queries";

const plural = (count: number) => count === 1 ? "1 question" : `${count.toLocaleString()} questions`;
const SECTION_PREVIEW_LIMIT = 6;

export function collectionIcon(kind: BankCollection["kind"]) {
  if (kind === "topic") return Tag01Icon;
  if (kind === "custom") return FolderLibraryIcon;
  return BookOpen01Icon;
}

function IconAction({ label, icon, ...props }: ComponentProps<typeof Button> & { label: string; icon: typeof Add01Icon }) {
  return <Tooltip>
    <TooltipTrigger asChild><Button {...props} type="button" size="icon-xs" variant="ghost" aria-label={label}>
      <HugeiconsIcon icon={icon} strokeWidth={1.5} />
    </Button></TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>;
}

/** Searchable scope selector for switching between All questions and any topic, document, section, or collection. */
export function CollectionPicker({ collections, total, activeId, disabled, onChoose }: {
  collections: BankCollection[];
  total: number;
  activeId: string | null;
  disabled?: boolean;
  onChoose: (collection: BankCollection | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = collections.find(collection => collection.id === activeId) ?? null;
  const topics = collections.filter(collection => collection.kind === "topic");
  const documents = collections.filter(collection => collection.kind === "source_document");
  const custom = collections.filter(collection => collection.kind === "custom");

  const pick = (collection: BankCollection | null) => {
    onChoose(collection);
    setOpen(false);
  };

  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <Button type="button" variant="outline" role="combobox" aria-expanded={open} aria-label="Filter by collection" disabled={disabled}
        className="h-9 max-w-full justify-between gap-2 font-normal sm:max-w-60">
        <span className="flex min-w-0 items-center gap-2">
          <HugeiconsIcon icon={current ? collectionIcon(current.kind) : Layers01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" />
          <span dir="auto" className="truncate">{current ? collectionLabel(current) : "All collections"}</span>
        </span>
        <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-80 p-0">
      <Command>
        <CommandInput placeholder="Find topic, document, or collection…" />
        <CommandList className="max-h-80">
          <CommandEmpty>No matching collection.</CommandEmpty>
          <CommandGroup>
            <CommandItem value="__all__ All questions" data-checked={!activeId ? "true" : undefined} onSelect={() => pick(null)}>
              <HugeiconsIcon icon={Layers01Icon} strokeWidth={1.5} className="text-muted-foreground" />
              <span className="flex-1 truncate">All questions</span>
              <span className="text-xs text-muted-foreground tabular-nums">{total.toLocaleString()}</span>
            </CommandItem>
          </CommandGroup>
          {topics.length > 0 && <>
            <CommandSeparator />
            <CommandGroup heading="Topics">
              {topics.map(topic => (
                <CommandItem key={topic.id} value={`topic ${topic.name} ${topic.id}`} data-checked={topic.id === activeId ? "true" : undefined} onSelect={() => pick(topic)}>
                  <HugeiconsIcon icon={Tag01Icon} strokeWidth={1.5} className="text-muted-foreground" />
                  <span dir="auto" className="min-w-0 flex-1 truncate">{topic.name}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{topic.count.toLocaleString()}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>}
          {documents.length > 0 && <>
            <CommandSeparator />
            <CommandGroup heading="Documents">
              {documents.flatMap(doc => {
                const sections = collections.filter(collection => collection.parentId === doc.id);
                return [
                  <CommandItem key={doc.id} value={`document ${doc.name} ${doc.id}`} data-checked={doc.id === activeId ? "true" : undefined} onSelect={() => pick(doc)}>
                    <HugeiconsIcon icon={BookOpen01Icon} strokeWidth={1.5} className="text-muted-foreground" />
                    <span dir="auto" className="min-w-0 flex-1 truncate">{doc.name}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{doc.count.toLocaleString()}</span>
                  </CommandItem>,
                  ...sections.map(section => (
                    <CommandItem key={section.id} value={`section ${doc.name} ${collectionLabel(section)} ${section.id}`}
                      data-checked={section.id === activeId ? "true" : undefined} className="ps-7" onSelect={() => pick(section)}>
                      <span dir="auto" className="min-w-0 flex-1 truncate">{collectionLabel(section)}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">{section.count.toLocaleString()}</span>
                    </CommandItem>
                  )),
                ];
              })}
            </CommandGroup>
          </>}
          {custom.length > 0 && <>
            <CommandSeparator />
            <CommandGroup heading="Collections">
              {custom.map(item => (
                <CommandItem key={item.id} value={`collection ${item.name} ${item.id}`} data-checked={item.id === activeId ? "true" : undefined} onSelect={() => pick(item)}>
                  <HugeiconsIcon icon={FolderLibraryIcon} strokeWidth={1.5} className="text-muted-foreground" />
                  <span dir="auto" className="min-w-0 flex-1 truncate">{item.name}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{item.count.toLocaleString()}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>}
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>;
}

/** Source Documents & Sections directory: groups imported PDFs as expandable index cards. */
export function DocumentsShelf({ query, onChoose, importAction }: {
  query: UseQueryResult<BankCollections, Error>;
  onChoose: (collection: BankCollection) => void;
  importAction?: ReactNode;
}) {
  const [filter, setFilter] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const needle = filter.trim().toLowerCase();

  return <QueryContent query={query} label="documents"
    loading={<div className="grid gap-4 md:grid-cols-2" aria-hidden="true">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-36 rounded-xl" />)}</div>}
    isEmpty={data => !data.collections.some(collection => collection.kind === "source_document")}
    emptyTitle="No source documents yet" emptyAction={importAction}>
    {({ collections }) => {
      const documents = collections.filter(collection => collection.kind === "source_document");
      const sectionsByDoc = new Map<string, BankCollection[]>();
      for (const collection of collections) {
        if (collection.kind === "source_section" && collection.parentId) {
          const list = sectionsByDoc.get(collection.parentId) ?? [];
          list.push(collection);
          sectionsByDoc.set(collection.parentId, list);
        }
      }
      const matches = documents.flatMap(doc => {
        const allSections = sectionsByDoc.get(doc.id) ?? [];
        if (!needle) return [{ doc, sections: allSections, docMatched: true }];
        const docHit = doc.name.toLowerCase().includes(needle);
        const matchedSections = docHit ? allSections : allSections.filter(s => collectionLabel(s).toLowerCase().includes(needle));
        return docHit || matchedSections.length > 0 ? [{ doc, sections: matchedSections, docMatched: docHit }] : [];
      });

      return <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-full sm:max-w-sm">
            <InputGroup>
              <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} /></InputGroupAddon>
              <InputGroupInput type="search" aria-label="Filter documents" placeholder="Filter documents or sections" dir="auto"
                maxLength={120} value={filter} onChange={event => setFilter(event.target.value)} />
            </InputGroup>
          </div>
          <span className="ms-auto text-sm text-muted-foreground tabular-nums">{matches.length} {matches.length === 1 ? "document" : "documents"}</span>
        </div>

        {matches.length === 0 ? (
          <Empty className="min-h-48 rounded-xl border border-dashed py-12">
            <EmptyHeader className="gap-1">
              <EmptyMedia variant="icon"><HugeiconsIcon icon={SearchRemoveIcon} strokeWidth={1.5} /></EmptyMedia>
              <EmptyTitle>No matching documents</EmptyTitle>
            </EmptyHeader>
            <EmptyContent><Button variant="outline" size="sm" onClick={() => setFilter("")}>Clear search</Button></EmptyContent>
          </Empty>
        ) : (
          <ul aria-label="Source documents" className="grid gap-4 md:grid-cols-2">
            {matches.map(({ doc, sections }) => {
              const showAll = !!needle || expanded.has(doc.id) || sections.length <= SECTION_PREVIEW_LIMIT;
              const visibleSections = showAll ? sections : sections.slice(0, SECTION_PREVIEW_LIMIT);
              return <li key={doc.id} className="flex flex-col gap-3 rounded-xl bg-muted/35 p-4 transition-colors hover:bg-muted/50 dark:bg-card dark:hover:bg-card/85">
                <button type="button" onClick={() => onChoose(doc)}
                  className="group flex w-full items-start gap-3 rounded-md text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background/80 text-muted-foreground transition-colors group-hover:text-foreground dark:bg-muted/60">
                    <HugeiconsIcon icon={BookOpen01Icon} strokeWidth={1.5} className="size-4.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block font-medium leading-snug break-words group-hover:underline">{doc.name}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">{plural(doc.count)}</span>
                  </span>
                </button>
                {sections.length > 0 && <div className="flex flex-col gap-1.5 border-t border-border/50 pt-3">
                  <ul aria-label={`${doc.name} sections`} className="grid gap-1.5 sm:grid-cols-2">
                    {visibleSections.map(section => (
                      <li key={section.id} className="min-w-0">
                        <button type="button" onClick={() => onChoose(section)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg bg-background/75 px-2.5 py-1.5 text-start text-xs transition-colors outline-none hover:bg-background focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-muted/45 dark:hover:bg-muted">
                          <span dir="auto" className="min-w-0 flex-1 truncate font-medium text-foreground">{section.name}</span>
                          <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground tabular-nums">
                            {section.firstPage && <span>p.{section.firstPage}</span>}
                            <Badge variant="secondary" className="h-4.5 px-1.5 text-[11px] font-normal">{section.count}</Badge>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {sections.length > SECTION_PREVIEW_LIMIT && !needle && (
                    <Button type="button" variant="ghost" size="xs" className="self-start text-muted-foreground"
                      onClick={() => setExpanded(previous => {
                        const next = new Set(previous);
                        if (next.has(doc.id)) next.delete(doc.id); else next.add(doc.id);
                        return next;
                      })}>
                      {expanded.has(doc.id) ? "Show fewer sections" : `Show all ${sections.length} sections`}
                    </Button>
                  )}
                </div>}
              </li>;
            })}
          </ul>
        )}
      </div>;
    }}
  </QueryContent>;
}

/** Directory of Topics or Custom Collections, with search, creation, and inline renaming. */
export function CollectionShelf({ scope, kind, query, onChoose, manage = true }: {
  scope: BankScope;
  /** Create and rename; managers only. */
  manage?: boolean;
  kind: "topic" | "custom";
  query: UseQueryResult<BankCollections, Error>;
  onChoose: (collection: BankCollection) => void;
}) {
  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLowerCase();
  const isTopic = kind === "topic";
  const noun = isTopic ? "topic" : "collection";
  const pluralNoun = isTopic ? "topics" : "collections";
  const Icon = isTopic ? Tag01Icon : FolderLibraryIcon;
  const createTrigger = <Button size="sm"><HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} />New {noun}</Button>;

  return <QueryContent query={query} label={pluralNoun}
    loading={<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-18 rounded-xl" />)}</div>}
    isEmpty={data => !data.collections.some(collection => collection.kind === kind)}
    emptyTitle={`No ${pluralNoun} yet`}
    emptyAction={manage ? <CollectionDialog scope={scope} target={{ kind }} trigger={createTrigger} /> : undefined}>
    {({ collections }) => {
      const all = collections.filter(collection => collection.kind === kind);
      const visible = needle ? all.filter(item => item.name.toLowerCase().includes(needle)) : all;

      return <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-full sm:max-w-sm">
            <InputGroup>
              <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} /></InputGroupAddon>
              <InputGroupInput type="search" aria-label={`Filter ${pluralNoun}`} placeholder={`Filter ${pluralNoun}`} dir="auto"
                maxLength={120} value={filter} onChange={event => setFilter(event.target.value)} />
            </InputGroup>
          </div>
          <div className="ms-auto flex items-center gap-3">
            <span className="text-sm text-muted-foreground tabular-nums">{visible.length} {visible.length === 1 ? noun : pluralNoun}</span>
            {manage && <CollectionDialog scope={scope} target={{ kind }} trigger={createTrigger} />}
          </div>
        </div>

        {visible.length === 0 ? (
          <Empty className="min-h-48 rounded-xl border border-dashed py-12">
            <EmptyHeader className="gap-1">
              <EmptyMedia variant="icon"><HugeiconsIcon icon={SearchRemoveIcon} strokeWidth={1.5} /></EmptyMedia>
              <EmptyTitle>No matching {pluralNoun}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent><Button variant="outline" size="sm" onClick={() => setFilter("")}>Clear search</Button></EmptyContent>
          </Empty>
        ) : (
          <ul aria-label={isTopic ? "Topics" : "Collections"} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map(collection => (
              <li key={collection.id} className={cn("group flex items-center gap-2 rounded-xl bg-muted/35 p-3.5 transition-colors hover:bg-muted/55 dark:bg-card dark:hover:bg-card/85")}>
                <button type="button" onClick={() => onChoose(collection)}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background/80 text-muted-foreground transition-colors group-hover:text-foreground dark:bg-muted/60">
                    <HugeiconsIcon icon={Icon} strokeWidth={1.5} className="size-4.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate text-sm font-medium text-foreground">{collection.name}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">{plural(collection.count)}</span>
                  </span>
                </button>
                {manage && <span className="shrink-0 lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
                  <CollectionDialog scope={scope} target={{ kind, collection }}
                    trigger={<IconAction label={`Rename ${collection.name}`} icon={PencilEdit01Icon} />} />
                </span>}
              </li>
            ))}
          </ul>
        )}
      </div>;
    }}
  </QueryContent>;
}
