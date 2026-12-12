import { useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon, Archive02Icon, ArrowLeft01Icon, ArrowRight01Icon, BookOpen01Icon,
  Folder01Icon, FolderLibraryIcon, Layers01Icon, PencilEdit01Icon, Search01Icon, SearchRemoveIcon, Tag01Icon,
} from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { BankCollection } from "./bank-contract";
import { CollectionDialog } from "./collection-dialog";
import { collectionLabel, type BankScope } from "./queries";

export type FolderGroup = "sources" | "topics" | "collections";

export type BankLocation =
  | { kind: "root" }
  | { kind: "all" }
  | { kind: "group"; group: FolderGroup }
  | { kind: "collection"; id: string }
  | { kind: "archived" };

const GROUP_META: Record<FolderGroup, { label: string; icon: typeof Folder01Icon }> = {
  sources: { label: "Sources", icon: BookOpen01Icon },
  topics: { label: "Topics", icon: Tag01Icon },
  collections: { label: "Collections", icon: FolderLibraryIcon },
};

const pluralQuestions = (count: number) => count === 1 ? "1 question" : `${count.toLocaleString()} questions`;
const pluralItems = (count: number, singular: string, plural: string) => count === 1 ? `1 ${singular}` : `${count.toLocaleString()} ${plural}`;
const SECTION_PREVIEW_LIMIT = 6;

export function folderGroupOf(kind: BankCollection["kind"]): FolderGroup {
  if (kind === "topic") return "topics";
  if (kind === "custom") return "collections";
  return "sources";
}

export function locationEqual(a: BankLocation, b: BankLocation): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "group" && b.kind === "group") return a.group === b.group;
  if (a.kind === "collection" && b.kind === "collection") return a.id === b.id;
  return true;
}

export function buildFolderCrumbs(location: BankLocation, collections: BankCollection[]): { label: string; target: BankLocation }[] {
  const current = location.kind === "collection" ? collections.find(c => c.id === location.id) : undefined;
  const parentDoc = current?.kind === "source_section" && current.parentId
    ? collections.find(c => c.id === current.parentId)
    : undefined;

  const crumbs: { label: string; target: BankLocation }[] = [
    { label: "Question bank", target: { kind: "root" } },
  ];

  if (location.kind === "all") {
    crumbs.push({ label: "All questions", target: location });
  } else if (location.kind === "archived") {
    crumbs.push({ label: "Archived", target: location });
  } else if (location.kind === "group") {
    crumbs.push({ label: GROUP_META[location.group].label, target: location });
  } else if (current) {
    const group = folderGroupOf(current.kind);
    crumbs.push({ label: GROUP_META[group].label, target: { kind: "group", group } });
    if (parentDoc) {
      crumbs.push({ label: parentDoc.name, target: { kind: "collection", id: parentDoc.id } });
    }
    crumbs.push({ label: collectionLabel(current), target: location });
  }
  return crumbs;
}

/** Breadcrumb trail with Back navigation for Drive-style folder browsing (used inside modals). */
export function BankBreadcrumb({
  location, collections, canGoBack, onBack, onNavigate, trailing,
}: {
  location: BankLocation;
  collections: BankCollection[];
  canGoBack: boolean;
  onBack: () => void;
  onNavigate: (next: BankLocation) => void;
  trailing?: ReactNode;
}) {
  const crumbs = buildFolderCrumbs(location, collections);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm">
      {canGoBack && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button type="button" variant="ghost" size="icon-xs" aria-label="Back" onClick={onBack} className="shrink-0 text-muted-foreground">
              <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Back</TooltipContent>
        </Tooltip>
      )}
      <nav aria-label="Folder path" className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        {crumbs.map((crumb, index) => {
          const isLast = index === crumbs.length - 1;
          return (
            <span key={`${crumb.target.kind}-${index}`} className="flex min-w-0 items-center gap-1">
              {index > 0 && <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
              {isLast ? (
                <span dir="auto" aria-current="location" className="truncate font-medium text-foreground">{crumb.label}</span>
              ) : (
                <Button type="button" variant="ghost" size="xs" className="h-7 max-w-52 px-1.5 font-normal text-muted-foreground hover:text-foreground"
                  onClick={() => onNavigate(crumb.target)}>
                  <span dir="auto" className="truncate">{crumb.label}</span>
                </Button>
              )}
            </span>
          );
        })}
      </nav>
      {trailing && <div className="flex shrink-0 items-center gap-1.5">{trailing}</div>}
    </div>
  );
}

/** Drive-style root folder grid: Sources, Topics, Collections, All questions, and optional Archived. */
export function RootFolderStrip({
  collections, totalCount, archivedCount, showArchived, onOpenAll, onOpenGroup, onOpenArchived,
}: {
  collections: BankCollection[];
  totalCount?: number;
  archivedCount?: number;
  showArchived?: boolean;
  onOpenAll: () => void;
  onOpenGroup: (group: FolderGroup) => void;
  onOpenArchived?: () => void;
}) {
  const sourceCount = collections.filter(c => c.kind === "source_document").length;
  const topicCount = collections.filter(c => c.kind === "topic").length;
  const customCount = collections.filter(c => c.kind === "custom").length;

  const folders: { key: string; label: string; meta: string; icon: typeof Folder01Icon; onClick: () => void }[] = [
    { key: "sources", label: "Sources", meta: pluralItems(sourceCount, "document", "documents"), icon: BookOpen01Icon, onClick: () => onOpenGroup("sources") },
    { key: "topics", label: "Topics", meta: pluralItems(topicCount, "topic", "topics"), icon: Tag01Icon, onClick: () => onOpenGroup("topics") },
    { key: "collections", label: "Collections", meta: pluralItems(customCount, "collection", "collections"), icon: FolderLibraryIcon, onClick: () => onOpenGroup("collections") },
    { key: "all", label: "All questions", meta: totalCount !== undefined ? pluralQuestions(totalCount) : "Browse all", icon: Layers01Icon, onClick: onOpenAll },
  ];
  if (showArchived && onOpenArchived) {
    folders.push({
      key: "archived",
      label: "Archived",
      meta: pluralQuestions(archivedCount ?? 0),
      icon: Archive02Icon,
      onClick: onOpenArchived,
    });
  }

  return (
    <ul aria-label="Folders" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {folders.map(folder => (
        <li key={folder.key} className="min-w-0">
          <button type="button" onClick={folder.onClick}
            className="group flex w-full items-center gap-3.5 rounded-xl bg-muted/40 p-4 text-start transition-colors outline-none hover:bg-muted/70 focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-card dark:hover:bg-card/85">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-background/85 text-muted-foreground transition-colors group-hover:text-foreground dark:bg-muted/60">
              <HugeiconsIcon icon={folder.icon} strokeWidth={1.5} className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-foreground">{folder.label}</span>
              <span className="mt-0.5 block truncate text-xs text-muted-foreground tabular-nums">{folder.meta}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Folder directory for Sources, Topics, or Collections inside the Drive browser. */
export function FolderGroupGrid({
  group, collections, scope, manage = false, onOpenCollection, importAction,
}: {
  group: FolderGroup;
  collections: BankCollection[];
  scope?: BankScope;
  manage?: boolean;
  onOpenCollection: (collection: BankCollection) => void;
  importAction?: ReactNode;
}) {
  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLowerCase();

  const kind: BankCollection["kind"] = group === "sources" ? "source_document" : group === "topics" ? "topic" : "custom";
  const noun = group === "sources" ? "document" : group === "topics" ? "topic" : "collection";
  const pluralNoun = group === "sources" ? "documents" : group === "topics" ? "topics" : "collections";
  const Icon = GROUP_META[group].icon;

  const items = collections.filter(c => c.kind === kind);
  const sectionsByDoc = new Map<string, BankCollection[]>();
  if (group === "sources") {
    for (const c of collections) {
      if (c.kind === "source_section" && c.parentId) {
        const list = sectionsByDoc.get(c.parentId) ?? [];
        list.push(c);
        sectionsByDoc.set(c.parentId, list);
      }
    }
  }

  const createTrigger = manage && scope && (kind === "topic" || kind === "custom") ? (
    <CollectionDialog scope={scope} target={{ kind }}
      trigger={<Button size="sm"><HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} />New {noun}</Button>} />
  ) : undefined;

  if (items.length === 0) {
    return (
      <Empty className="min-h-48 rounded-xl border border-dashed py-12">
        <EmptyHeader className="gap-1">
          <EmptyMedia variant="icon"><HugeiconsIcon icon={Icon} strokeWidth={1.5} /></EmptyMedia>
          <EmptyTitle>No {pluralNoun} yet</EmptyTitle>
        </EmptyHeader>
        {(createTrigger || importAction) && <EmptyContent>{createTrigger ?? importAction}</EmptyContent>}
      </Empty>
    );
  }

  const visible = needle ? items.filter(item => item.name.toLowerCase().includes(needle)) : items;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="w-full sm:max-w-xs">
          <InputGroup>
            <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} /></InputGroupAddon>
            <InputGroupInput type="search" aria-label={`Filter ${pluralNoun}`} placeholder={`Filter ${pluralNoun}`} dir="auto"
              maxLength={120} value={filter} onChange={event => setFilter(event.target.value)} />
          </InputGroup>
        </div>
        <div className="ms-auto flex items-center gap-3">
          <span className="text-xs text-muted-foreground tabular-nums">{pluralItems(visible.length, noun, pluralNoun)}</span>
          {createTrigger}
        </div>
      </div>

      {visible.length === 0 ? (
        <Empty className="min-h-40 rounded-xl border border-dashed py-10">
          <EmptyHeader className="gap-1">
            <EmptyMedia variant="icon"><HugeiconsIcon icon={SearchRemoveIcon} strokeWidth={1.5} /></EmptyMedia>
            <EmptyTitle>No matching {pluralNoun}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent><Button variant="outline" size="sm" onClick={() => setFilter("")}>Clear filter</Button></EmptyContent>
        </Empty>
      ) : (
        <ul aria-label={GROUP_META[group].label} className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map(item => {
            const sectionCount = sectionsByDoc.get(item.id)?.length ?? 0;
            const meta = sectionCount > 0
              ? `${pluralQuestions(item.count)} · ${pluralItems(sectionCount, "section", "sections")}`
              : pluralQuestions(item.count);
            return (
              <li key={item.id} className="group flex items-center gap-2 rounded-xl bg-muted/40 p-3.5 transition-colors hover:bg-muted/65 dark:bg-card dark:hover:bg-card/85">
                <button type="button" onClick={() => onOpenCollection(item)}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background/85 text-muted-foreground transition-colors group-hover:text-foreground dark:bg-muted/60">
                    <HugeiconsIcon icon={Icon} strokeWidth={1.5} className="size-4.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block truncate text-sm font-medium text-foreground">{item.name}</span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground tabular-nums">{meta}</span>
                  </span>
                </button>
                {manage && scope && (kind === "topic" || kind === "custom") && (
                  <span className="shrink-0 lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
                    <CollectionDialog scope={scope} target={{ kind, collection: item }}
                      trigger={
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button type="button" size="icon-xs" variant="ghost" aria-label={`Rename ${item.name}`}>
                              <HugeiconsIcon icon={PencilEdit01Icon} strokeWidth={1.5} />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>Rename {item.name}</TooltipContent>
                        </Tooltip>
                      } />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Child section folders shown above a source document's questions. */
export function DocumentSectionsStrip({
  documentName, sections, onOpenSection,
}: {
  documentName: string;
  sections: BankCollection[];
  onOpenSection: (section: BankCollection) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  if (sections.length === 0) return null;
  const visible = expanded || sections.length <= SECTION_PREVIEW_LIMIT ? sections : sections.slice(0, SECTION_PREVIEW_LIMIT);
  return (
    <div className="flex flex-col gap-2">
      <ul aria-label={`${documentName} sections`} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map(section => (
          <li key={section.id} className="min-w-0">
            <button type="button" onClick={() => onOpenSection(section)}
              className="group flex w-full items-center gap-2.5 rounded-xl bg-muted/40 px-3 py-2.5 text-start text-sm transition-colors outline-none hover:bg-muted/70 focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-card dark:hover:bg-card/85">
              <HugeiconsIcon icon={Folder01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
              <span dir="auto" className="min-w-0 flex-1 truncate font-medium text-foreground">{section.name}</span>
              <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                {section.firstPage && <span>p.{section.firstPage}</span>}
                <Badge variant="secondary" className="h-5 px-1.5 text-[11px] font-normal">{section.count}</Badge>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {sections.length > SECTION_PREVIEW_LIMIT && (
        <Button type="button" variant="ghost" size="xs" className="self-start text-muted-foreground" onClick={() => setExpanded(v => !v)}>
          {expanded ? "Show fewer sections" : `Show all ${sections.length} sections`}
        </Button>
      )}
    </div>
  );
}
