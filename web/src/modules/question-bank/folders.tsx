import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight01Icon, BookOpen01Icon, Cancel01Icon, CheckmarkCircle02Icon,
  Folder01Icon, FolderLibraryIcon, PencilEdit01Icon, Search01Icon, SearchRemoveIcon, Tag01Icon,
} from "@hugeicons/core-free-icons";
import { cardVariant } from "@/components/shared/card-variant";
import { LateSkeleton } from "@/components/shared/late-skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { rise } from "@/lib/rise";
import { cn } from "@/lib/utils";
import { useAcademyScope } from "@/modules/auth";
import { renameQuestionBankCollection } from "./bank";
import type { BankCollection } from "./bank-contract";
import { bankKeys, type BankScope } from "./queries";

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
const CARD_EASE = [0.22, 1, 0.36, 1] as const;

export function folderGroupOf(kind: BankCollection["kind"]): FolderGroup {
  if (kind === "topic") return "topics";
  if (kind === "custom") return "collections";
  return "sources";
}

export type CollectionCrumb =
  | { label: string; target: { kind: "root"; tab?: FolderGroup } }
  | { label: string; target: { kind: "collection"; id: string } };

/**
 * Builds the folder breadcrumb trail for an open collection without page numbers.
 * - Library (`mode: "header"`): `Question bank > Document > Section` (or `Question bank > Topic`).
 * - Modal (`mode: "modal"`): `Sources > Document > Section` (or `Topics > Topic`), where clicking the first crumb returns to folders.
 */
export function buildCollectionCrumbs(collectionId: string, collections: BankCollection[], mode: "header" | "modal" = "header"): CollectionCrumb[] {
  const current = collections.find(c => c.id === collectionId);
  if (!current) return mode === "header" ? [{ label: "Question bank", target: { kind: "root" } }] : [];
  const group = folderGroupOf(current.kind);
  const parentDoc = current.kind === "source_section" && current.parentId
    ? collections.find(c => c.id === current.parentId)
    : undefined;

  const crumbs: CollectionCrumb[] = [
    mode === "header"
      ? { label: "Question bank", target: { kind: "root", tab: group } }
      : { label: GROUP_META[group].label, target: { kind: "root", tab: group } },
  ];
  if (parentDoc) crumbs.push({ label: parentDoc.name, target: { kind: "collection", id: parentDoc.id } });
  crumbs.push({ label: current.name, target: { kind: "collection", id: current.id } });
  return crumbs;
}

/** Inline clickable breadcrumb bar for the assessment picker modal (no Back button, no page numbers). */
export function ModalFolderBreadcrumb({
  collectionId, collections, onSelect,
}: {
  collectionId: string;
  collections: BankCollection[];
  onSelect: (target: CollectionCrumb["target"]) => void;
}) {
  const crumbs = buildCollectionCrumbs(collectionId, collections, "modal");
  return (
    <nav aria-label="Folder path" className="flex min-w-0 items-center gap-1 overflow-hidden text-sm">
      {crumbs.map((crumb, index) => {
        const isLast = index === crumbs.length - 1;
        return (
          <span key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-1">
            {index > 0 && <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
            {isLast ? (
              <span dir="auto" aria-current="location" className="truncate font-medium text-foreground">{crumb.label}</span>
            ) : (
              <Button type="button" variant="ghost" size="xs" className="h-7 min-w-0 max-w-44 shrink px-0 text-sm font-normal text-muted-foreground hover:text-foreground"
                onClick={() => onSelect(crumb.target)}>
                <span dir="auto" className="truncate">{crumb.label}</span>
              </Button>
            )}
          </span>
        );
      })}
    </nav>
  );
}

/** Drive-style box folder card with optional inline renaming for topics and custom collections. */
function FolderBoxCard({
  title, meta, badge, icon, surface = "filled", onClick, onRename,
}: {
  title: string;
  meta: string;
  badge?: string;
  icon: typeof Folder01Icon;
  surface?: CardSurface;
  onClick: () => void;
  onRename?: (nextName: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [saving, setSaving] = useState(false);

  async function commit() {
    if (saving || !onRename) return;
    const trimmed = draft.trim();
    if (!trimmed || trimmed === title) {
      setDraft(title);
      setEditing(false);
      return;
    }
    setSaving(true);
    const ok = await onRename(trimmed);
    setSaving(false);
    if (ok) setEditing(false);
  }

  function startEdit() {
    setDraft(title);
    setEditing(true);
  }

  function cancelEdit() {
    setDraft(title);
    setEditing(false);
  }

  return (
    <Card className={cn(
      cardVariant(surface),
      "group relative h-full gap-0 p-0 transition-all duration-150 ease-out",
      !editing && (surface === "border"
        ? "hover:-translate-y-0.5 hover:bg-muted/40 hover:shadow-xs active:translate-y-0 active:scale-[0.985]"
        : "hover:-translate-y-0.5 hover:bg-muted/50 hover:shadow-xs active:translate-y-0 active:scale-[0.985] dark:hover:bg-card/80"),
    )}>
      {editing ? (
        <form className="flex h-full min-h-34 w-full flex-col justify-between gap-3 rounded-xl p-4"
          onSubmit={event => { event.preventDefault(); void commit(); }}>
          <div className="flex w-full items-start justify-between gap-2">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-foreground dark:bg-muted/50">
              <HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-5" />
            </span>
            <div className="flex items-center gap-0.5">
              <Button type="submit" size="icon-xs" variant="ghost" disabled={saving || !draft.trim()} aria-label="Save name">
                <HugeiconsIcon icon={CheckmarkCircle02Icon} strokeWidth={1.5} />
              </Button>
              <Button type="button" size="icon-xs" variant="ghost" disabled={saving} aria-label="Cancel rename" onClick={cancelEdit}>
                <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} />
              </Button>
            </div>
          </div>
          <div className="min-w-0 space-y-1">
            <Input
              dir="auto"
              maxLength={120}
              value={draft}
              disabled={saving}
              autoFocus
              aria-label={`Rename ${title}`}
              className="h-8 px-2 text-sm"
              onFocus={event => event.currentTarget.select()}
              onChange={event => setDraft(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Escape") { event.preventDefault(); cancelEdit(); }
              }}
            />
            <span className="block truncate text-xs text-muted-foreground tabular-nums">{meta}</span>
          </div>
        </form>
      ) : (
        <>
          <button type="button" onClick={onClick}
            className="flex h-full min-h-34 w-full flex-col justify-between gap-4 rounded-xl p-4 text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            <div className="flex w-full items-start justify-between gap-2">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-muted-foreground transition-all duration-150 group-hover:scale-105 group-hover:text-foreground dark:bg-muted/50">
                <HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-5" />
              </span>
              {badge && <Badge variant="secondary" className="h-5 px-1.5 text-[11px] font-normal tabular-nums">{badge}</Badge>}
            </div>
            <div className="min-w-0 space-y-0.5">
              <span dir="auto" className="line-clamp-2 text-sm font-medium leading-snug text-foreground">{title}</span>
              <span className="block truncate text-xs text-muted-foreground tabular-nums">{meta}</span>
            </div>
          </button>
          {onRename && (
            <div className="absolute top-3 right-3 lg:opacity-0 lg:transition-opacity lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" size="icon-xs" variant="ghost" aria-label={`Rename ${title}`} onClick={startEdit}>
                    <HugeiconsIcon icon={PencilEdit01Icon} strokeWidth={1.5} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Rename</TooltipContent>
              </Tooltip>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

/** Mirrors the folder grid layout with staggered rise-in skeleton cards. */
export function FolderGridSkeleton({ surface = "filled", count = 8 }: { surface?: CardSurface; count?: number }) {
  return (
    <div aria-hidden="true" className={cn("grid gap-3", surface === "border" ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4")}>
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className="rise-in h-34 rounded-xl" style={rise(Math.min(index + 1, 8))} />
      ))}
    </div>
  );
}

/** Grid of actual folder box cards for Sources, Topics, or Collections. */
export function FolderGroupGrid({
  group, collections, pending = false, scope, manage = false, surface = "filled", showFilter = true, onOpenCollection, importAction,
}: {
  group: FolderGroup;
  collections: BankCollection[];
  pending?: boolean;
  scope?: BankScope;
  manage?: boolean;
  surface?: CardSurface;
  showFilter?: boolean;
  onOpenCollection: (collection: BankCollection) => void;
  importAction?: ReactNode;
}) {
  const [filter, setFilter] = useState("");
  const client = useQueryClient();
  const isCurrent = useAcademyScope();
  const reduceMotion = useReducedMotion();
  const needle = filter.trim().toLowerCase();

  const kind: BankCollection["kind"] = group === "sources" ? "source_document" : group === "topics" ? "topic" : "custom";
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

  async function handleRename(collection: BankCollection, nextName: string): Promise<boolean> {
    if (!scope) return false;
    const academyId = scope.academyId;
    try {
      const result = await renameQuestionBankCollection({ data: { academyId, id: collection.id, name: nextName } });
      void client.invalidateQueries({ queryKey: bankKeys.collections(scope) });
      if (!isCurrent(academyId)) return false;
      if (!result.ok) { toast.error(result.message); return false; }
      return true;
    } catch {
      if (isCurrent(academyId)) toast.error("Couldn’t rename folder. Try again.");
      return false;
    }
  }

  const visible = needle ? items.filter(item => item.name.toLowerCase().includes(needle)) : items;

  return (
    <div className="relative flex flex-col gap-4">
      <LateSkeleton pending={pending} skeleton={<FolderGridSkeleton surface={surface} count={surface === "border" ? 6 : 8} />} />
      {pending ? null : items.length === 0 ? (
        <Empty className="rise-in min-h-48 rounded-xl border border-dashed py-12" style={rise(1)}>
          <EmptyHeader className="gap-1">
            <EmptyMedia variant="icon"><HugeiconsIcon icon={Icon} strokeWidth={1.5} /></EmptyMedia>
            <EmptyTitle>No {pluralNoun} yet</EmptyTitle>
          </EmptyHeader>
          {importAction && <EmptyContent>{importAction}</EmptyContent>}
        </Empty>
      ) : (
        <>
          {showFilter && items.length > 8 && (
            <div className="rise-in w-full sm:max-w-xs" style={rise(1)}>
              <InputGroup>
                <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} /></InputGroupAddon>
                <InputGroupInput type="search" aria-label={`Filter ${pluralNoun}`} placeholder={`Filter ${pluralNoun}`} dir="auto"
                  maxLength={120} value={filter} onChange={event => setFilter(event.target.value)} />
              </InputGroup>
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
              {visible.map((item, index) => {
                const sectionCount = sectionsByDoc.get(item.id)?.length ?? 0;
                const meta = sectionCount > 0
                  ? `${pluralQuestions(item.count)} · ${pluralItems(sectionCount, "section", "sections")}`
                  : pluralQuestions(item.count);
                return (
                  <motion.li
                    key={item.id}
                    layout={reduceMotion ? undefined : "position"}
                    initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: reduceMotion ? 0 : 0.24, delay: reduceMotion ? 0 : Math.min(index * 0.03, 0.21), ease: CARD_EASE }}
                    className="min-w-0">
                    <FolderBoxCard
                      title={item.name}
                      meta={meta}
                      icon={Icon}
                      surface={surface}
                      onClick={() => onOpenCollection(item)}
                      onRename={manage && scope && (kind === "topic" || kind === "custom")
                        ? nextName => handleRename(item, nextName)
                        : undefined}
                    />
                  </motion.li>
                );
              })}
            </ul>
          )}
        </>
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
  const reduceMotion = useReducedMotion();
  if (sections.length === 0) return null;
  const visible = expanded || sections.length <= SECTION_PREVIEW_LIMIT ? sections : sections.slice(0, SECTION_PREVIEW_LIMIT);
  return (
    <div className="flex flex-col gap-2.5">
      <ul aria-label={`${documentName} sections`} className={cn("grid gap-3", surface === "border" ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4")}>
        {visible.map((section, index) => (
          <motion.li
            key={section.id}
            layout={reduceMotion ? undefined : "position"}
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.2, delay: reduceMotion ? 0 : Math.min(index * 0.025, 0.18), ease: CARD_EASE }}
            className="min-w-0">
            <FolderBoxCard
              title={section.name}
              meta={pluralQuestions(section.count)}
              badge={section.firstPage ? `p.${section.firstPage}` : undefined}
              icon={Folder01Icon}
              surface={surface}
              onClick={() => onOpenSection(section)}
            />
          </motion.li>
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
