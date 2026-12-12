import { useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon, ArrowLeft01Icon, ArrowRight01Icon, BookOpen01Icon,
  Folder01Icon, FolderLibraryIcon, PencilEdit01Icon, Search01Icon, SearchRemoveIcon, Tag01Icon,
} from "@hugeicons/core-free-icons";
import { cardVariant } from "@/components/shared/card-variant";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { BankCollection } from "./bank-contract";
import { CollectionDialog } from "./collection-dialog";
import { collectionLabel, type BankScope } from "./queries";

export type FolderGroup = "sources" | "topics" | "collections";
export type LibraryRootTab = FolderGroup | "all" | "archived";
export type PickerRootTab = FolderGroup | "all";
export type CardSurface = "filled" | "border";

const GROUP_META: Record<FolderGroup, { label: string; icon: typeof Folder01Icon }> = {
  sources: { label: "Sources", icon: BookOpen01Icon },
  topics: { label: "Topics", icon: Tag01Icon },
  collections: { label: "Collections", icon: FolderLibraryIcon },
};

const pluralQuestions = (count: number) => count === 1 ? "1 question" : `${count.toLocaleString()} questions`;
const pluralItems = (count: number, singular: string, plural: string) => count === 1 ? `1 ${singular}` : `${count.toLocaleString()} ${plural}`;
const SECTION_PREVIEW_LIMIT = 8;

export function folderGroupOf(kind: BankCollection["kind"]): FolderGroup {
  if (kind === "topic") return "topics";
  if (kind === "custom") return "collections";
  return "sources";
}

export type CollectionCrumb =
  | { label: string; target: { kind: "root"; tab?: FolderGroup } }
  | { label: string; target: { kind: "collection"; id: string } };

/** Builds the folder breadcrumb trail for an open collection (document, section, topic, or custom collection). */
export function buildCollectionCrumbs(collectionId: string, collections: BankCollection[], includeRoot = true): CollectionCrumb[] {
  const current = collections.find(c => c.id === collectionId);
  if (!current) return includeRoot ? [{ label: "Question bank", target: { kind: "root" } }] : [];
  const group = folderGroupOf(current.kind);
  const parentDoc = current.kind === "source_section" && current.parentId
    ? collections.find(c => c.id === current.parentId)
    : undefined;

  const crumbs: CollectionCrumb[] = [];
  if (includeRoot) crumbs.push({ label: "Question bank", target: { kind: "root", tab: group } });
  crumbs.push({ label: GROUP_META[group].label, target: { kind: "root", tab: group } });
  if (parentDoc) crumbs.push({ label: parentDoc.name, target: { kind: "collection", id: parentDoc.id } });
  crumbs.push({ label: collectionLabel(current), target: { kind: "collection", id: current.id } });
  return crumbs;
}

/** Compact inline breadcrumb bar with Back button (used inside the assessment picker modal). */
export function ModalFolderBreadcrumb({
  collectionId, collections, onBack, onSelect,
}: {
  collectionId: string;
  collections: BankCollection[];
  onBack: () => void;
  onSelect: (target: CollectionCrumb["target"]) => void;
}) {
  const crumbs = buildCollectionCrumbs(collectionId, collections, false);
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-sm">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="ghost" size="icon-xs" aria-label="Back" onClick={onBack} className="shrink-0 text-muted-foreground">
            <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Back</TooltipContent>
      </Tooltip>
      <nav aria-label="Folder path" className="flex min-w-0 items-center gap-1 overflow-hidden">
        {crumbs.map((crumb, index) => {
          const isLast = index === crumbs.length - 1;
          return (
            <span key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-1">
              {index > 0 && <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
              {isLast ? (
                <span dir="auto" aria-current="location" className="truncate font-medium text-foreground">{crumb.label}</span>
              ) : (
                <Button type="button" variant="ghost" size="xs" className="h-7 max-w-44 px-1.5 font-normal text-muted-foreground hover:text-foreground"
                  onClick={() => onSelect(crumb.target)}>
                  <span dir="auto" className="truncate">{crumb.label}</span>
                </Button>
              )}
            </span>
          );
        })}
      </nav>
    </div>
  );
}

/** Drive-style box folder card: vertical box proportions with icon header and title/meta footer. */
function FolderBoxCard({
  title, meta, badge, icon, surface = "filled", onClick, action,
}: {
  title: string;
  meta: string;
  badge?: string;
  icon: typeof Folder01Icon;
  surface?: CardSurface;
  onClick: () => void;
  action?: ReactNode;
}) {
  return (
    <Card className={cn(
      cardVariant(surface),
      "group relative h-full gap-0 p-0 transition-colors",
      surface === "border" ? "hover:bg-muted/40" : "hover:bg-muted/50 dark:hover:bg-card/80",
    )}>
      <button type="button" onClick={onClick}
        className="flex h-full min-h-34 w-full flex-col justify-between gap-4 rounded-xl p-4 text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <div className="flex w-full items-start justify-between gap-2">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground transition-colors group-hover:text-foreground dark:bg-muted/50">
            <HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-5" />
          </span>
          {badge && <Badge variant="secondary" className="h-5 px-1.5 text-[11px] font-normal tabular-nums">{badge}</Badge>}
        </div>
        <div className="min-w-0 space-y-0.5">
          <span dir="auto" className="line-clamp-2 text-sm font-medium leading-snug text-foreground">{title}</span>
          <span className="block truncate text-xs text-muted-foreground tabular-nums">{meta}</span>
        </div>
      </button>
      {action && (
        <div className="absolute top-3 right-3 lg:opacity-0 lg:transition-opacity lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
          {action}
        </div>
      )}
    </Card>
  );
}

/** Grid of actual folder box cards for Sources, Topics, or Collections. */
export function FolderGroupGrid({
  group, collections, scope, manage = false, surface = "filled", showFilter = true, onOpenCollection, importAction,
}: {
  group: FolderGroup;
  collections: BankCollection[];
  scope?: BankScope;
  manage?: boolean;
  surface?: CardSurface;
  showFilter?: boolean;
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
      trigger={<Button size="sm" variant="outline"><HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} />New {noun}</Button>} />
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
      {(showFilter || createTrigger) && (
        <div className="flex flex-wrap items-center gap-2.5">
          {showFilter && items.length > 6 && (
            <div className="w-full sm:max-w-xs">
              <InputGroup>
                <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} /></InputGroupAddon>
                <InputGroupInput type="search" aria-label={`Filter ${pluralNoun}`} placeholder={`Filter ${pluralNoun}`} dir="auto"
                  maxLength={120} value={filter} onChange={event => setFilter(event.target.value)} />
              </InputGroup>
            </div>
          )}
          <div className="ms-auto flex items-center gap-3">
            <span className="text-xs text-muted-foreground tabular-nums">{pluralItems(visible.length, noun, pluralNoun)}</span>
            {createTrigger}
          </div>
        </div>
      )}

      {visible.length === 0 ? (
        <Empty className="min-h-40 rounded-xl border border-dashed py-10">
          <EmptyHeader className="gap-1">
            <EmptyMedia variant="icon"><HugeiconsIcon icon={SearchRemoveIcon} strokeWidth={1.5} /></EmptyMedia>
            <EmptyTitle>No matching {pluralNoun}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent><Button variant="outline" size="sm" onClick={() => setFilter("")}>Clear filter</Button></EmptyContent>
        </Empty>
      ) : (
        <ul aria-label={GROUP_META[group].label} className={cn("grid gap-3", surface === "border" ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4")}>
          {visible.map(item => {
            const sectionCount = sectionsByDoc.get(item.id)?.length ?? 0;
            const meta = sectionCount > 0
              ? `${pluralQuestions(item.count)} · ${pluralItems(sectionCount, "section", "sections")}`
              : pluralQuestions(item.count);
            return (
              <li key={item.id} className="min-w-0">
                <FolderBoxCard
                  title={item.name}
                  meta={meta}
                  icon={Icon}
                  surface={surface}
                  onClick={() => onOpenCollection(item)}
                  action={manage && scope && (kind === "topic" || kind === "custom") ? (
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
                  ) : undefined}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Child section box folder cards shown above a source document's questions. */
export function DocumentSectionsStrip({
  documentName, sections, surface = "filled", onOpenSection,
}: {
  documentName: string;
  sections: BankCollection[];
  surface?: CardSurface;
  onOpenSection: (section: BankCollection) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  if (sections.length === 0) return null;
  const visible = expanded || sections.length <= SECTION_PREVIEW_LIMIT ? sections : sections.slice(0, SECTION_PREVIEW_LIMIT);
  return (
    <div className="flex flex-col gap-2.5">
      <ul aria-label={`${documentName} sections`} className={cn("grid gap-3", surface === "border" ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4")}>
        {visible.map(section => (
          <li key={section.id} className="min-w-0">
            <FolderBoxCard
              title={section.name}
              meta={pluralQuestions(section.count)}
              badge={section.firstPage ? `p.${section.firstPage}` : undefined}
              icon={Folder01Icon}
              surface={surface}
              onClick={() => onOpenSection(section)}
            />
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
