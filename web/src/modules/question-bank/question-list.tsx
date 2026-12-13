import { plainText } from "@/components/shared/assessment/images/tokens";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon, ArrowDown01Icon, ArrowLeft01Icon, ArrowRight01Icon,
  BookOpen01Icon, CheckmarkCircle02Icon, Image01Icon, Layers01Icon,
  Link04Icon, MoreHorizontalIcon, Search01Icon, Tag01Icon, ViewIcon,
} from "@hugeicons/core-free-icons";
import { cardVariant } from "@/components/shared/card-variant";
import { LateSkeleton } from "@/components/shared/late-skeleton";
import { MathText } from "@/components/shared/math-text";
import { QueryContent } from "@/components/shared/query-content";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { rise } from "@/lib/rise";
import { cn } from "@/lib/utils";
import { LabelOverflow, type Label } from "@/modules/labels";
import { pageSize, type BankCollection, type BankSummary } from "./bank-contract";
import type { useBankBrowse } from "./browse";
import { fileTitle, questionNumber } from "./queries";

type Browse = ReturnType<typeof useBankBrowse>;
export type GroupBy = "document" | "page" | "topic" | "status" | "none";
export type ViewLayout = "list" | "cards";

export function BankSearch({ browse, id }: { browse: Browse; id: string }) {
  return <InputGroup>
    <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} /></InputGroupAddon>
    <InputGroupInput id={id} type="search" aria-label="Search questions" placeholder="Search questions" dir="auto"
      maxLength={200} value={browse.text} onChange={event => browse.setText(event.target.value)} />
  </InputGroup>;
}

function Indicator({ icon, label, className }: { icon: typeof AlertCircleIcon; label: string; className?: string }) {
  return <Tooltip>
    <TooltipTrigger asChild><span role="img" aria-label={label} className={cn("flex size-6 items-center justify-center text-muted-foreground", className)}>
      <HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-4" />
    </span></TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>;
}

type Group = { key: string; title: string; subtitle?: string; icon?: typeof BookOpen01Icon; rows: BankSummary[] };

function pageSpan(rows: BankSummary[]) {
  const pages = [...new Set(rows.map(row => row.page).filter((p): p is number => typeof p === "number"))].sort((a, b) => a - b);
  if (pages.length === 0) return undefined;
  return pages.length === 1 ? `Page ${pages[0]}` : `Pages ${pages[0]}–${pages[pages.length - 1]}`;
}

/** Groups the loaded page locally without altering server order inside each bucket. */
function groupRows(rows: BankSummary[], mode: GroupBy, collections?: BankCollection[]): Group[] {
  if (mode === "none") return [{ key: "all", title: "", rows }];

  if (mode === "page") {
    const groups: Group[] = [];
    for (const row of rows) {
      const key = `${row.file ?? ""}|${row.page ?? ""}`;
      const last = groups.at(-1);
      if (last?.key === key) last.rows.push(row);
      else groups.push({
        key,
        icon: BookOpen01Icon,
        title: [row.file && fileTitle(row.file), row.page && `Page ${row.page}`].filter(Boolean).join(" · ") || "No source",
        rows: [row],
      });
    }
    return groups;
  }

  if (mode === "document") {
    const groups: Group[] = [];
    for (const row of rows) {
      const key = row.file ?? "__none__";
      const last = groups.at(-1);
      if (last?.key === key) last.rows.push(row);
      else groups.push({
        key,
        icon: BookOpen01Icon,
        title: row.file ? fileTitle(row.file) : "No source",
        rows: [row],
      });
    }
    for (const group of groups) group.subtitle = pageSpan(group.rows);
    return groups;
  }

  if (mode === "topic") {
    const topics = new Map((collections ?? []).filter(c => c.kind === "topic").map(c => [c.id, c.name]));
    const buckets = new Map<string, Group>();
    const unassigned: BankSummary[] = [];
    for (const row of rows) {
      const ids = row.collections.filter(id => topics.has(id));
      if (!ids.length) { unassigned.push(row); continue; }
      for (const id of ids) {
        const name = topics.get(id)!;
        const existing = buckets.get(id);
        if (existing) existing.rows.push(row);
        else buckets.set(id, { key: id, title: name, icon: Tag01Icon, rows: [row] });
      }
    }
    const groups = [...buckets.values()].sort((a, b) => a.title.localeCompare(b.title));
    if (unassigned.length) groups.push({ key: "__unassigned__", title: "No topic", icon: Layers01Icon, rows: unassigned });
    return groups;
  }

  const needsAnswer = rows.filter(row => !row.answered);
  const answered = rows.filter(row => row.answered);
  const groups: Group[] = [];
  if (needsAnswer.length) groups.push({ key: "needs-answer", title: "Needs answer", icon: AlertCircleIcon, rows: needsAnswer });
  if (answered.length) groups.push({ key: "answered", title: "Answered", icon: CheckmarkCircle02Icon, rows: answered });
  return groups;
}

function pageWindow(current: number, count: number): (number | "ellipsis")[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i);
  const pages: (number | "ellipsis")[] = [0];
  const start = Math.max(1, current - 1);
  const end = Math.min(count - 2, current + 1);
  if (start > 1) pages.push("ellipsis");
  for (let i = start; i <= end; i++) pages.push(i);
  if (end < count - 2) pages.push("ellipsis");
  pages.push(count - 1);
  return pages;
}

function sourceCaption(item: BankSummary, groupBy: GroupBy) {
  if (groupBy === "page") return null;
  if (groupBy === "document") return item.page ? `p. ${item.page}` : null;
  const parts = [item.file && fileTitle(item.file), item.page && `p. ${item.page}`].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

function FitBadge({ reason }: { reason: string | null }) {
  if (!reason) return null;
  return <Badge variant="outline" className="h-5 font-normal text-muted-foreground">{reason}</Badge>;
}

/** Paginated question rows or cards with grouping, bulk page selection, and separated async states. */
export function QuestionList({
  browse, activeId, onOpen, onPreview, selected, onSelect, emptyAction, collections, labels, menu, rowMenu,
  layout = "list", groupBy = "page", defaultCollapsed = false, surface = "filled", fit, onBroadenSearch,
  groupToggleSignal, onGroupStateChange,
}: {
  /** In the picker: why a row can't be added to the selected part, or null when it can. */
  fit?: (row: BankSummary) => string | null;
  browse: Browse;
  activeId?: string;
  onOpen: (row: BankSummary, shiftKey?: boolean) => void;
  /** Separate preview button on each row (used in the assessment picker so row clicks toggle selection). */
  onPreview?: (row: BankSummary) => void;
  selected?: Set<string>;
  onSelect?: (id: string, on: boolean, shiftKey?: boolean) => void;
  emptyAction?: ReactNode;
  /** Shows each row's topics and collections by name. */
  collections?: BankCollection[];
  /** The academy's question label catalog, to show each row's labels. */
  labels?: readonly Label[];
  /** Context-menu items for a row. */
  menu?: (row: BankSummary) => ReactNode;
  /** Dropdown-menu items for the visible row action button. */
  rowMenu?: (row: BankSummary) => ReactNode;
  layout?: ViewLayout;
  groupBy?: GroupBy;
  /** Start every group collapsed (used in All questions). */
  defaultCollapsed?: boolean;
  /** Border card wrapper for modal/same-fill surfaces. */
  surface?: "filled" | "border";
  /** Offered on empty search results inside a folder so the user can broaden to the whole bank. */
  onBroadenSearch?: () => void;
  /** External expand/collapse all trigger (controlled from the toolbar button beside View options). */
  groupToggleSignal?: { expand: boolean; seq: number } | null;
  /** Reports whether multiple groups are shown and whether any are collapsed. */
  onGroupStateChange?: (state: { canToggle: boolean; anyCollapsed: boolean }) => void;
}) {
  // Stores keys whose state differs from `defaultCollapsed`, so toggling works without knowing keys up front.
  const [toggled, setToggled] = useState<Set<string>>(() => new Set());
  const [prevDefault, setPrevDefault] = useState(defaultCollapsed);
  const reduceMotion = useReducedMotion();
  if (prevDefault !== defaultCollapsed) {
    setPrevDefault(defaultCollapsed);
    setToggled(new Set());
  }
  const names = useMemo(() => new Map(collections?.map(collection => [collection.id, collection.name])), [collections]);
  const isOpen = (key: string) => defaultCollapsed ? toggled.has(key) : !toggled.has(key);
  const toggle = (key: string, open: boolean) => setToggled(previous => {
    const next = new Set(previous);
    const shouldToggle = defaultCollapsed ? open : !open;
    if (shouldToggle) next.add(key); else next.delete(key);
    return next;
  });

  const shownRowsMemo = useMemo(() => {
    const rows = browse.page.data?.rows ?? [];
    return fit ? rows.filter(row => fit(row) !== "Not available here") : rows;
  }, [browse.page.data?.rows, fit]);
  const groupsMemo = useMemo(() => groupRows(shownRowsMemo, groupBy, collections), [shownRowsMemo, groupBy, collections]);
  const canToggleGroups = groupBy !== "none" && groupsMemo.length > 1;
  const anyGroupCollapsed = groupsMemo.some(group => defaultCollapsed ? !toggled.has(group.key) : toggled.has(group.key));

  useEffect(() => {
    onGroupStateChange?.({ canToggle: canToggleGroups, anyCollapsed: anyGroupCollapsed });
  }, [canToggleGroups, anyGroupCollapsed, onGroupStateChange]);

  // Apply each expand/collapse-all request once, during render, instead of in an effect.
  const [appliedToggleSignal, setAppliedToggleSignal] = useState<typeof groupToggleSignal>(null);
  if (groupToggleSignal !== appliedToggleSignal) {
    setAppliedToggleSignal(groupToggleSignal);
    if (groupToggleSignal) {
      const allKeys = new Set(groupsMemo.map(g => g.key));
      setToggled(groupToggleSignal.expand === defaultCollapsed ? allKeys : new Set());
    }
  }

  const renderIndicators = (item: BankSummary) => (
    <span className="flex shrink-0 items-center gap-0.5">
      {!item.answered && (
        <Indicator icon={AlertCircleIcon} label={item.choice ? "No answer confirmed" : "No model answer"} className="text-amber-600 dark:text-amber-400" />
      )}
      {item.figures && <Indicator icon={Image01Icon} label="Has figures" />}
      {item.lessonId && <Indicator icon={Link04Icon} label="Linked to a Library lesson" />}
    </span>
  );

  const renderActionsMenu = (item: BankSummary) => rowMenu && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon-xs" aria-label="Question actions" className="shrink-0 text-muted-foreground hover:text-foreground">
          <HugeiconsIcon icon={MoreHorizontalIcon} strokeWidth={1.5} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">{rowMenu(item)}</DropdownMenuContent>
    </DropdownMenu>
  );

  const renderRow = (item: BankSummary, groupKey: string) => {
    const number = questionNumber(item.printedNumber);
    const chips = item.collections.map(id => names.get(id)).filter((name): name is string => !!name);
    const tags = labels?.filter(label => item.labels.includes(label.id)) ?? [];
    const source = sourceCaption(item, groupBy);
    const isSelected = selected?.has(item.id) ?? false;
    const isActive = item.id === activeId;
    const mismatch = fit ? fit(item) : null;
    const previewButton = onPreview && (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="ghost" size="icon-xs"
            aria-label={`Preview ${number ? `question ${number}` : "question"}`}
            className="shrink-0 text-muted-foreground hover:text-foreground"
            onClick={() => onPreview(item)}>
            <HugeiconsIcon icon={ViewIcon} strokeWidth={1.5} />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Preview question</TooltipContent>
      </Tooltip>
    );

    const listBody = (
      <li
        onMouseDown={event => { if (event.shiftKey && onSelect) event.preventDefault(); }}
        className={cn("flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/40",
          isActive && "bg-muted/60", isSelected && "bg-primary/[0.04]", mismatch && "opacity-70")}>
        {onSelect && (
          <Checkbox checked={isSelected} disabled={Boolean(mismatch)}
            aria-label={`Select ${number ? `question ${number}` : "question"}`}
            onClick={event => {
              if (event.shiftKey) {
                event.preventDefault();
                onSelect(item.id, !isSelected, true);
              }
            }}
            onCheckedChange={checked => onSelect(item.id, checked === true, false)} />
        )}
        <button type="button" aria-current={isActive ? "true" : undefined} onClick={event => onOpen(item, event.shiftKey)}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-md py-0.5 text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <span className="w-7 shrink-0 font-mono text-xs font-medium text-muted-foreground tabular-nums">{number ?? "—"}</span>
          <span className="min-w-0 flex-1 space-y-1">
            <MathText value={plainText(item.prompt)} className="line-clamp-2 text-sm leading-6 text-foreground" />
            {(chips.length > 0 || tags.length > 0) && (
              <span className="flex flex-wrap items-center gap-1.5">
                {chips.slice(0, 3).map(name => (
                  <Badge key={name} variant="secondary" className="h-5 max-w-44 font-normal"><span dir="auto" className="truncate">{name}</span></Badge>
                ))}
                {chips.length > 3 && <Badge variant="secondary" className="h-5 font-normal">+{chips.length - 3}</Badge>}
                {tags.length > 0 && <LabelOverflow labels={tags} className="min-w-16 flex-none basis-auto" />}
              </span>
            )}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-2">
          {source && <span dir="auto" className="hidden max-w-36 truncate text-xs text-muted-foreground tabular-nums sm:inline">{source}</span>}
          <span className="hidden text-xs text-muted-foreground sm:inline">{item.choice ? "Choice" : "Written"}</span>
          {fit && <FitBadge reason={mismatch} />}
          {renderIndicators(item)}
          {previewButton}
          {renderActionsMenu(item)}
        </div>
      </li>
    );

    const cardBody = (
      <li className={cn("flex flex-col gap-3 rounded-xl bg-muted/35 p-4 transition-colors hover:bg-muted/55 dark:bg-card dark:hover:bg-card/85",
        isActive && "bg-muted/65 dark:bg-muted/50",
        isSelected && "bg-primary/[0.06] ring-2 ring-primary/30",
        mismatch && "opacity-70")}>
        <div className="flex items-center gap-2">
          {onSelect && (
            <Checkbox checked={isSelected} disabled={Boolean(mismatch)}
              aria-label={`Select ${number ? `question ${number}` : "question"}`} onCheckedChange={checked => onSelect(item.id, checked === true)} />
          )}
          {number && <span className="font-mono text-xs font-medium text-muted-foreground tabular-nums">#{number}</span>}
          {source && <span dir="auto" className="min-w-0 truncate text-xs text-muted-foreground tabular-nums">{source}</span>}
          <span className="ms-auto shrink-0 text-xs text-muted-foreground">
            {item.choice ? "Choice" : "Written"}
          </span>
          {fit && <FitBadge reason={mismatch} />}
          {renderIndicators(item)}
          {previewButton}
          {renderActionsMenu(item)}
        </div>
        <button type="button" aria-current={isActive ? "true" : undefined} onClick={() => onOpen(item)}
          className="min-w-0 flex-1 rounded-md text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <MathText value={plainText(item.prompt)} className="line-clamp-4 text-sm leading-relaxed text-foreground" />
        </button>
        {(chips.length > 0 || tags.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-2.5">
            {chips.slice(0, 3).map(name => (
              <Badge key={name} variant="secondary" className="h-5 max-w-44 font-normal"><span dir="auto" className="truncate">{name}</span></Badge>
            ))}
            {chips.length > 3 && <Badge variant="secondary" className="h-5 font-normal">+{chips.length - 3}</Badge>}
            {tags.length > 0 && <LabelOverflow labels={tags} className="min-w-16" />}
          </div>
        )}
      </li>
    );

    const element = layout === "cards" ? cardBody : listBody;
    const key = `${groupKey}:${item.id}`;
    return menu ? <ContextMenu key={key}>
      <ContextMenuTrigger asChild>{element}</ContextMenuTrigger>
      <ContextMenuContent className="w-52">{menu(item)}</ContextMenuContent>
    </ContextMenu> : <Fragment key={key}>{element}</Fragment>;
  };

  const visibleRows = (rows: BankSummary[]) => fit ? rows.filter(row => fit(row) !== "Not available here") : rows;
  const listSkeleton = (
    <div className={layout === "cards" ? "grid gap-3 md:grid-cols-2" : "space-y-2"} aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className={cn("rise-in rounded-xl", layout === "cards" ? "h-36" : "h-16")} style={rise(i + 1)} />
      ))}
    </div>
  );

  return <div className="relative flex min-h-0 flex-1 flex-col">
    <LateSkeleton pending={browse.page.isPending && !browse.page.error} skeleton={listSkeleton} />
    <QueryContent query={browse.page} label="questions" loading={false}
    isEmpty={data => !visibleRows(data.rows).length}
    emptyTitle={browse.filtered ? "No matching questions" : browse.archived ? "No archived questions" : "No saved questions"}
    emptyAction={browse.filtered ? (
      <div className="flex flex-wrap justify-center gap-2">
        {onBroadenSearch && <Button variant="outline" size="sm" onClick={onBroadenSearch}>Search all questions</Button>}
        <Button variant="outline" size="sm" onClick={browse.clear}>Clear filters</Button>
      </div>
    ) : browse.archived ? undefined : emptyAction}>
    {data => {
      const shownRows = visibleRows(data.rows);
      const groups = groupRows(shownRows, groupBy, collections);
      const grouped = groupBy !== "none";

      return <div className="rise-in flex min-h-0 flex-1 flex-col gap-3" style={rise(1)}>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!grouped ? (
            layout === "cards"
              ? <ul aria-label="Questions" className="grid gap-3 md:grid-cols-2">{shownRows.map(row => renderRow(row, "all"))}</ul>
              : surface === "border"
                ? <Card className={cn(cardVariant("border"), "gap-0 overflow-hidden py-0")}><ul aria-label="Questions" className="divide-y divide-border/50">{shownRows.map(row => renderRow(row, "all"))}</ul></Card>
                : <div className="overflow-hidden rounded-xl bg-muted/35 dark:bg-card"><ul aria-label="Questions" className="divide-y divide-border/50">{shownRows.map(row => renderRow(row, "all"))}</ul></div>
          ) : (
            <ul aria-label="Questions" className="space-y-4">
              {groups.map(group => {
                const open = isOpen(group.key);
                const GroupIcon = group.icon;
                const groupIds = group.rows.filter(r => !fit || fit(r) === null).map(r => r.id);
                const allInGroup = groupIds.length > 0 && groupIds.every(id => selected?.has(id));
                return <Collapsible key={group.key} asChild open={open} onOpenChange={next => toggle(group.key, next)}>
                  <li className={layout === "list" ? "overflow-hidden rounded-xl bg-muted/35 dark:bg-card" : "space-y-2.5"}>
                    <div className={cn(
                      "flex w-full items-center gap-3 text-sm font-medium transition-colors",
                      layout === "list"
                        ? "bg-muted/60 px-4 py-2.5 hover:bg-muted/85 dark:bg-muted/40 dark:hover:bg-muted/60"
                        : "rounded-lg px-2 py-1.5 hover:bg-muted/50",
                    )}>
                      {onSelect && (
                        <Checkbox checked={allInGroup} aria-label={`Select all in ${group.title}`}
                          onCheckedChange={checked => {
                            const on = checked === true;
                            for (const id of groupIds) onSelect(id, on);
                          }} />
                      )}
                      <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                        {GroupIcon && <HugeiconsIcon icon={GroupIcon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" />}
                        <span dir="auto" className="min-w-0 truncate">{group.title}</span>{" "}
                        <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={1.5} className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200", !open && "-rotate-90")} />
                        {group.subtitle && <span className="ms-auto hidden shrink-0 text-xs font-normal text-muted-foreground tabular-nums sm:inline">{group.subtitle}</span>}{" "}
                        <Badge variant="secondary" className={cn("h-5 shrink-0 px-1.5 text-[11px] font-normal tabular-nums", !group.subtitle && "ms-auto")}>{group.rows.length}</Badge>
                      </CollapsibleTrigger>
                    </div>
                    <CollapsibleContent forceMount>
                      <AnimatePresence initial={false}>
                        {open && (
                          <motion.div
                            key="content"
                            initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                            transition={{ duration: reduceMotion ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
                            className="overflow-hidden">
                            <ul className={layout === "cards" ? "grid gap-3 md:grid-cols-2" : "divide-y divide-border/50"} aria-label={group.title}>
                              {group.rows.map(row => renderRow(row, group.key))}
                            </ul>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </CollapsibleContent>
                  </li>
                </Collapsible>;
              })}
            </ul>
          )}
        </div>

        {(browse.previous || browse.next) && (
          <nav aria-label="Question pages" className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button variant="outline" size="sm" disabled={!browse.previous} onClick={browse.previous}>
              <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={1.5} />Previous
            </Button>
            {browse.total > pageSize && (
              <>
                <span className="text-xs text-muted-foreground tabular-nums sm:hidden">
                  Page {browse.currentPage + 1} of {browse.pageCount}
                </span>
                <div className="hidden items-center gap-1 sm:flex">
                  {pageWindow(browse.currentPage, browse.pageCount).map((entry, index) => entry === "ellipsis" ? (
                    <span key={`e-${index}`} className="px-1.5 text-xs text-muted-foreground">…</span>
                  ) : (
                    <Button key={entry} type="button" size="sm"
                      variant={entry === browse.currentPage ? "secondary" : "ghost"}
                      className="h-8 min-w-8 px-2 tabular-nums"
                      aria-label={`Page ${entry + 1}`}
                      aria-current={entry === browse.currentPage ? "page" : undefined}
                      onClick={() => browse.goTo(entry)}>
                      {entry + 1}
                    </Button>
                  ))}
                </div>
              </>
            )}
            <Button variant="outline" size="sm" disabled={!browse.next} onClick={browse.next}>
              Next<HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} />
            </Button>
          </nav>
        )}
      </div>;
    }}
  </QueryContent>
  </div>;
}
