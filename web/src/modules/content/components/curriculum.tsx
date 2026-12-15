import { useEffect, useRef, useState, type DragEvent, type FocusEvent, type PointerEvent as RowPointerEvent, type ReactNode } from "react";
import { format, parseISO } from "date-fns";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon, ArrowDown01Icon, ArrowMoveDownRightIcon, ArrowMoveUpLeftIcon, ArrowRight01Icon, ArrowUp01Icon, Cancel01Icon, CenterFocusIcon,
  Edit02Icon, FileAddIcon, Folder01Icon, FolderAddIcon, FolderOpenIcon, Image01Icon, MoreHorizontalIcon,
} from "@hugeicons/core-free-icons";
import { formatAcademyRelative } from "@/lib/academy-time";
import { rise } from "@/lib/rise";
import { cn } from "@/lib/utils";
import { LabelOverflow, type Label } from "@/modules/labels";
import { ActionBar, ActionBarSeparator } from "@/components/ui/action-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { ContextMenu, ContextMenuCheckboxItem, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ArtworkArt } from "@/components/shared/artwork/art";
import { ArtworkTilePicker, type ArtworkChoice } from "@/components/shared/artwork/tile-picker";
import { findArtwork } from "@/lib/artwork";
import type { ContentWorkspace } from "../data";
import type { LessonType } from "../fields";
import { dropDestination, findNode, keyboardMoves, lessonCount, planMoves, selectionOrder, type CurriculumNode, type CurriculumSection, type Destination, type DropZone } from "../curriculum";
import type { ContentLesson } from "../types";
import { LessonClassBadges } from "./class-badges";
import { LessonActions, LessonMenu, type LessonMenuActions } from "./menu";
import { LessonStatusSquare } from "./status-square";

export type Node = CurriculumNode<ContentLesson>;
/** What the tree can ask its page to do. The database decides permission; these only hide what can't succeed. */
export type CurriculumOps = {
  writable: boolean; manager: boolean; userId: string;
  canMove: (node: Node) => boolean;
  /** Moves run in this order, each from where the previous left the tree. */
  onMove: (moves: { node: Node; to: Destination }[]) => void;
  onAddLesson: (parentId: string | null) => void;
  onAddSection: (parentId: string | null) => void;
  onPlace: (section: CurriculumSection) => void;
  onRename: (section: CurriculumSection) => void;
  onRequireOrder: (section: CurriculumSection, required: boolean) => void;
  /** Sets or clears a section's artwork; the same people who may rename it. */
  onArtwork: (section: CurriculumSection, value: ArtworkChoice) => void;
  onScope: (section: CurriculumSection) => void;
  /** The row being named in place: a new lesson or section at the end of `parentId`, or the section or lesson `id` being renamed. */
  editing: { kind: "lesson" | "section"; programId: string; parentId: string | null } | { kind: "rename"; id: string } | null;
  /** Resolves false when the write was refused, keeping the row for a retry. */
  onCommit: (name: string) => Promise<boolean>;
  onCancel: () => void;
};
/** Selected rows; `anchor` is where a Shift-click range starts. */
export type CurriculumSelection = { ids: string[]; anchor: string | null };
type Pick = "single" | "toggle" | "range";
const pickOf = (event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): Pick | null => event.shiftKey ? "range" : event.ctrlKey || event.metaKey ? "toggle" : null;
type Shown = { labels: Label[]; labelIds: Record<string, string[]>; types: LessonType[]; schedules: ContentWorkspace["schedules"]; href: (lessonId: string) => string; menu: LessonMenuActions };

/** A collapse arrow: a ghost button without the hover or expanded background. */
const BARE = "text-muted-foreground hover:bg-transparent aria-expanded:bg-transparent dark:hover:bg-transparent";
/** Row actions appear on hover or focus, always on touch. */
const REVEAL = "absolute inset-y-0 end-2 flex items-center opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 has-data-[state=open]:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none";

// The scroll margin keeps a focused row clear of the phone's floating action bar.
const ROW = "group/row relative flex min-h-10 items-center gap-2 pe-2 outline-none transition-colors max-sm:scroll-mb-16";
/** Each level steps in 1.5rem; lessons sit a further 0.5rem in, so they read as the contents of their section. */
const indent = (depth: number, lesson = false) => ({ paddingInlineStart: `${0.75 + depth * 1.5 + (lesson ? 0.5 : 0)}rem` });

/**
 * One program's curriculum as compact rows. Rows drag like the material editor's: onto a row's top or bottom edge to
 * place it beside, onto a section's middle to move it inside. A selected row moves with the arrow keys (← out of its
 * section, → into the section above) or the action bar. Ctrl/Cmd and Shift select several, which move together; Ctrl/Cmd+X
 * cuts them and Ctrl/Cmd+V moves them into the selected section, or after the selected lesson. The page owns the selection
 * and the cut so only one tree has them. `results` replaces the tree with search matches and their paths.
 */
export function CurriculumTree({ programId, title, nodes, tree, results, ops, shown, actions, selection, onSelection, cut, onCut }: {
  programId: string; title: string; nodes: Node[]; tree: Node[]; results: { node: Node; path: string[] }[] | null; ops: CurriculumOps; shown: Shown; actions?: ReactNode;
  selection: CurriculumSelection | null; onSelection: (selection: CurriculumSelection | null) => void; cut: string[]; onCut: (ids: string[]) => void;
}) {
  // What's collapsed is remembered per program in this browser.
  const [memory, setMemory] = useState(() => recall(programId));
  const collapsed = memory.collapsed, fold = memory.folded;
  const remember = (next: (current: Collapsed) => Collapsed) => setMemory(current => {
    const value = next(current);
    try { localStorage.setItem(collapseKey(programId), JSON.stringify({ ids: [...value.collapsed], folded: value.folded })); } catch { /* Best effort. */ }
    return value;
  });
  const setCollapsed = (next: (current: ReadonlySet<string>) => ReadonlySet<string>) => remember(current => ({ ...current, collapsed: next(current.collapsed) }));
  const setFolded = (folded: boolean) => remember(current => ({ ...current, folded }));
  const draft = ops.editing && ops.editing.kind !== "rename" && ops.editing.programId === programId ? ops.editing : null;
  // A new row opens its program and section.
  const folded = fold && !draft;
  const draftRow = (depth: number) => draft && <DraftRow key="draft" kind={draft.kind} depth={depth} ops={ops} />;
  const [dragged, setDragged] = useState<string[] | null>(null);
  const picked = results ? [] : (selection?.ids ?? []).filter(id => findNode(tree, id));
  const group = selectionOrder(tree, new Set(picked));
  const movable = group.length > 0 && group.every(id => ops.canMove(findNode(tree, id)!)) ? group : null;
  const cutSet = new Set(cut);
  /** Sends planned moves, keeping keyboard focus on the first moved row as it re-renders elsewhere. */
  function apply(moves: { id: string; to: Destination }[] | null) {
    if (!moves?.length) return;
    ops.onMove(moves.map(m => ({ node: findNode(tree, m.id)!, to: m.to })));
    const id = moves[0].id;
    refocus.current = { id, from: document.querySelector<HTMLElement>(`[data-curriculum-row="${id}"]`) };
  }
  // The moved row renders after the page's cache update, often as a new element; focus follows it there.
  const refocus = useRef<{ id: string; from: HTMLElement | null } | null>(null);
  useEffect(() => {
    const pending = refocus.current;
    const row = pending && document.querySelector<HTMLElement>(`[data-curriculum-row="${pending.id}"]`);
    if (!pending || !row) return;
    if (row !== document.activeElement) row.focus();
    if (row !== pending.from) refocus.current = null;
  });
  const visible = (list: readonly Node[]): string[] => list.flatMap(n => [n.id, ...n.kind === "section" && !collapsed.has(n.id) ? visible(n.children) : []]);
  function pick(id: string, how: Pick) {
    const ids = picked;
    if (how === "toggle") { const next = ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]; onSelection(next.length ? { ids: next, anchor: id } : null); return; }
    const anchor = selection?.anchor && ids.length ? selection.anchor : null;
    if (how === "range" && anchor) {
      const order = visible(nodes), from = order.indexOf(anchor), to = order.indexOf(id);
      if (from >= 0 && to >= 0) { onSelection({ ids: order.slice(Math.min(from, to), Math.max(from, to) + 1), anchor }); return; }
    }
    onSelection({ ids: [id], anchor: id });
  }
  /** Pastes the cut rows into the selected section, or after the selected row. */
  function paste(target: Node) {
    const ids = selectionOrder(tree, cutSet).filter(id => id !== target.id);
    const moves = planMoves(tree, ids, (t, id) => dropDestination(t, id, target.id, target.kind === "section" ? "into" : "after"));
    if (!moves) return;
    apply(moves); onCut([]); onSelection({ ids, anchor: ids[0] ?? null });
  }
  useEffect(() => {
    if (!picked.length) return;
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Tab") refocus.current = null;
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable=true], [role=dialog], [role=menu], [role=listbox]")) return;
      if (event.key === "Escape") { onSelection(null); onCut([]); return; }
      const command = event.ctrlKey || event.metaKey;
      if (command && event.key.toLowerCase() === "x" && movable) { event.preventDefault(); onCut(movable); return; }
      if (command && event.key.toLowerCase() === "v" && cut.length && picked.length === 1) { event.preventDefault(); paste(findNode(tree, picked[0])!); return; }
      const direction = ({ ArrowUp: "up", ArrowDown: "down", ArrowLeft: "out", ArrowRight: "in" } as const)[event.key as "ArrowUp"];
      if (!direction || !movable || command) return;
      event.preventDefault();
      apply(keyboardMoves(tree, movable, direction));
    };
    const outside = (event: PointerEvent) => {
      refocus.current = null;
      if (!(event.target as HTMLElement).closest("[data-curriculum-row], [data-curriculum-bar], [role=dialog], [role=menu]")) onSelection(null);
    };
    document.addEventListener("keydown", keys); document.addEventListener("pointerdown", outside);
    return () => { document.removeEventListener("keydown", keys); document.removeEventListener("pointerdown", outside); };
  });
  // The phone's bar appears after the focus scroll; bring the focused row clear of it.
  const barShown = !!movable;
  useEffect(() => { if (barShown) document.activeElement?.closest("[data-curriculum-row]")?.scrollIntoView({ block: "nearest" }); }, [barShown]);
  const drop = (target: Node, zone: DropZone) => { const ids = dragged; setDragged(null); if (ids) apply(planMoves(tree, ids, (t, id) => dropDestination(t, id, target.id, zone))); };
  // Rows rise in as they mount, staggered by depth and sibling order (capped), so a load cascades and an expanded section's children follow quickly.
  const row = (node: Node, depth: number, path?: string[], index = 0): ReactNode => {
    const open = !collapsed.has(node.id) || (!results && draft?.parentId === node.id);
    const props = { node, depth, path, step: Math.min(depth + index, 10), selected: picked.includes(node.id), cut: cutSet.has(node.id), dragged, ops, shown,
      drag: !results && ops.canMove(node), onPick: (how: Pick) => pick(node.id, how), onDrop: (zone: DropZone) => drop(node, zone),
      // A selected row drags the whole selection.
      onDragStart: () => setDragged(movable?.includes(node.id) ? movable : [node.id]), onDragEnd: () => setDragged(null) };
    if (node.kind === "lesson") return <LessonRow key={node.id} {...props} lesson={node.lesson} optional={node.optionalReview} />;
    return <SectionRow key={node.id} {...props} section={node.section} count={lessonCount(node)} open={open}
      onToggle={() => setCollapsed(current => { const next = new Set(current); if (open) next.add(node.id); else next.delete(node.id); return next; })}>
      {!results && open && [...node.children.map((child, i) => row(child, depth + 1, undefined, i)), draft?.parentId === node.id && draftRow(depth + 1)].filter(Boolean)}
    </SectionRow>;
  };
  const only = movable?.length === 1 ? findNode(tree, movable[0]) : undefined;
  const bar = (label: string, keys: string, icon: typeof Add01Icon, direction: "up" | "down" | "out" | "in") => {
    const moves = movable && keyboardMoves(tree, movable, direction);
    return <BarButton label={label} keys={keys} icon={icon} disabled={!moves} onClick={() => apply(moves)} />;
  };
  return <section aria-label={title} className={cn("flex flex-col gap-1.5", !folded && movable && "max-sm:pb-16")}>
    <div className="flex min-h-8 items-center justify-between gap-2 pe-2">
      <h2 className="min-w-0"><Button variant="ghost" size="sm" className={cn(BARE, "max-w-full ps-3 font-medium text-foreground hover:text-foreground aria-expanded:text-foreground")} aria-expanded={!folded} onClick={() => setFolded(!folded)}>
        <span className="truncate">{title}</span>
        <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} data-icon="inline-end" className={cn("text-muted-foreground transition-transform motion-reduce:transition-none", !folded && "rotate-90")} aria-hidden="true" />
      </Button></h2>
      {!folded && actions}
    </div>
    {!folded && <ol aria-label={`${title} curriculum`} className="overflow-hidden rounded-lg bg-card [&_li+li]:border-t [&_li+li]:border-border/60 [&_ol]:border-t [&_ol]:border-border/60">
      {results ? results.map(({ node, path }, i) => row(node, 0, path, i)) : nodes.map((node, i) => row(node, 0, undefined, i))}
      {/* Search results don't show sections' children, so a new row there sits at the end. */}
      {(results || !draft?.parentId) && draftRow(0)}
    </ol>}
    {!folded && movable && <ActionBar aria-label="Selected row" data-curriculum-bar="" className="max-sm:sticky max-sm:bottom-2 max-sm:left-auto max-sm:max-w-full max-sm:flex-nowrap max-sm:self-center max-sm:translate-x-0">
      <span className="flex min-w-0 max-w-56 items-center gap-2 px-2" aria-live="polite">
        <HugeiconsIcon icon={only?.kind === "lesson" ? FileAddIcon : Folder01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span dir="auto" className="truncate font-medium">{!only ? `${movable.length} selected` : only.kind === "section" ? only.section.name : only.lesson.draft.title}</span>
      </span>
      <ActionBarSeparator />
      {bar("Move up", "↑", ArrowUp01Icon, "up")}
      {bar("Move down", "↓", ArrowDown01Icon, "down")}
      {bar("Move out of section", "←", ArrowMoveUpLeftIcon, "out")}
      {bar("Move into section above", "→", ArrowMoveDownRightIcon, "in")}
      <ActionBarSeparator />
      <Button variant="ghost" size="icon-sm" onClick={() => onSelection(null)} aria-label="Clear selection"><HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} /></Button>
    </ActionBar>}
  </section>;
}

type Collapsed = { collapsed: ReadonlySet<string>; folded: boolean };
const collapseKey = (programId: string) => `edra:curriculum-collapsed:${programId}`;
/** A program's remembered collapsed sections and level; everything starts open without storage. */
function recall(programId: string): Collapsed {
  try {
    const saved: unknown = typeof window === "undefined" ? null : JSON.parse(localStorage.getItem(collapseKey(programId)) ?? "null");
    if (saved && typeof saved === "object" && "ids" in saved && Array.isArray(saved.ids))
      return { collapsed: new Set(saved.ids.filter((id): id is string => typeof id === "string")), folded: "folded" in saved && saved.folded === true };
  } catch { /* Unreadable: start open. */ }
  return { collapsed: new Set(), folded: false };
}

function BarButton({ label, keys, icon, disabled, onClick }: { label: string; keys: string; icon: typeof Add01Icon; disabled: boolean; onClick: () => void }) {
  return <Button variant="ghost" size="icon-sm" aria-label={label} title={`${label} (${keys})`} disabled={disabled} onClick={onClick}><HugeiconsIcon icon={icon} strokeWidth={1.5} /></Button>;
}

type RowProps = {
  node: Node; depth: number; path?: string[]; step: number; selected: boolean; cut: boolean; drag: boolean; dragged: string[] | null; ops: CurriculumOps; shown: Shown;
  onPick: (how: Pick) => void; onDragStart: () => void; onDragEnd: () => void; onDrop: (zone: DropZone) => void;
};
/** Drag, drop and selection handlers shared by both row kinds, as in the material editor. */
function useRow({ node, drag, dragged, selected, onPick, onDragStart, onDragEnd, onDrop }: RowProps) {
  const section = node.kind === "section", pointer = useRef(false);
  const [zone, setZone] = useState<DropZone | null>(null);
  function zoneAt(event: DragEvent): DropZone | null {
    if (!dragged || dragged.includes(node.id)) return null;
    const box = event.currentTarget.getBoundingClientRect(), y = (event.clientY - box.top) / box.height;
    if (node.kind === "section") return y < 0.25 ? "before" : y > 0.75 ? "after" : "into";
    return y < 0.5 ? "before" : "after";
  }
  const handlers = {
    tabIndex: 0, "data-curriculum-row": node.id, draggable: drag,
    // Pointers select through their own handlers (a section's click toggles it); keyboard focus selects the row alone.
    onPointerDown: (event: RowPointerEvent) => {
      pointer.current = true;
      // The actions button and the menus (portaled, but their events still bubble here) work without selecting the row.
      const target = event.target as HTMLElement;
      if (section || event.button !== 0 || !event.currentTarget.contains(target) || target.closest("[data-row-menu]")) return;
      // A plain press keeps a selection so it can be dragged; the click then narrows it.
      const how = pickOf(event) ?? (selected ? null : "single");
      if (how) onPick(how);
    },
    onPointerUp: () => { pointer.current = false; },
    onFocus: (event: FocusEvent) => { const clicked = pointer.current; pointer.current = false; if (event.target === event.currentTarget && !clicked) onPick("single"); },
    onDragStart: (event: DragEvent) => { event.dataTransfer.setData("text/plain", node.id); event.dataTransfer.effectAllowed = "move"; onDragStart(); },
    onDragEnd,
    onDragOver: (event: DragEvent) => { const next = zoneAt(event); if (next) event.preventDefault(); setZone(next); },
    onDragLeave: (event: DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as globalThis.Node | null)) setZone(null); },
    onDrop: (event: DragEvent) => { const at = zoneAt(event); event.preventDefault(); setZone(null); if (at) onDrop(at); },
  };
  const marker = (zone === "before" || zone === "after") && <span aria-hidden="true" className={cn("pointer-events-none absolute inset-x-3 h-0.5 rounded-full bg-primary", zone === "before" ? "top-0" : "bottom-0")} />;
  return { handlers, zone, marker };
}

function Path({ path }: { path?: string[] }) {
  return path?.length ? <span dir="auto" className="truncate text-xs text-muted-foreground">{path.join(" › ")} ›</span> : null;
}

function SectionRow({ section, count, open, onToggle, children, ...props }: RowProps & { section: CurriculumSection; count: number; open: boolean; onToggle: () => void; children: ReactNode }) {
  const { ops } = props;
  const renaming = ops.editing?.kind === "rename" && ops.editing.id === section.id;
  const { handlers, zone, marker } = useRow({ ...props, drag: props.drag && !renaming });
  const [picking, setPicking] = useState(false);
  // The menus return focus as they close, which would dismiss a picker opened from them; it opens after they close.
  const pickAfterMenu = useRef(false);
  const closeMenu = (event: Event) => {
    if (!pickAfterMenu.current) return focusName(event);
    pickAfterMenu.current = false;
    event.preventDefault();
    setPicking(true);
  };
  const onPickArtwork = () => { pickAfterMenu.current = true; };
  return <li className="rise-in" style={rise(props.step)}>
    <ContextMenu><ContextMenuTrigger asChild>
    <div {...handlers} style={indent(props.depth)} data-selected={props.selected || undefined}
      // Clicks from the menus, including their portals, don't toggle.
      onClick={event => { if (!event.currentTarget.contains(event.target as globalThis.Node) || (event.target as HTMLElement).closest("[data-row-menu], input")) return; const how = pickOf(event); if (how) { props.onPick(how); return; } if (event.detail === 2) props.onPick("single"); onToggle(); }}
      onKeyDown={event => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onToggle(); } }}
      className={cn(ROW, "cursor-pointer", findArtwork(section.artwork) && "py-2", props.drag && "cursor-grab active:cursor-grabbing", zone === "into" ? "bg-primary/5 ring-1 ring-primary/50 ring-inset" : props.selected ? "bg-primary/10" : "focus-visible:ring-1 focus-visible:ring-ring/50 focus-visible:ring-inset", props.cut && "opacity-50")}>
      {marker}
      <SectionArt section={section} open={open} ops={ops} picking={picking} onPicking={setPicking} />
      <span className="flex min-w-0 flex-1 items-center gap-1">
        <Path path={props.path} />
        {renaming ? <NameInput label={`Rename ${section.name}`} initial={section.name} ops={ops} />
          : <span dir="auto" className="truncate text-sm font-semibold text-muted-foreground">{section.name}</span>}
        <span className="shrink-0 ps-1 text-xs text-muted-foreground tabular-nums" aria-label={`${count} ${count === 1 ? "lesson" : "lessons"}`}>{count}</span>
        {/* Marks the row as a section that opens and closes. */}
        <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} aria-hidden="true" className={cn("size-3.5 shrink-0 text-muted-foreground/60 transition-transform motion-reduce:transition-none", open && "rotate-90")} />
        {/* The row toggles on click and Enter; this hidden button tells screen readers it expands, and its click reaches the row. */}
        <Button variant="ghost" size="icon-xs" className="sr-only" aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${section.name}`} tabIndex={-1} />
      </span>
      {/* Shown on hover or focus, always on touch, like the row's actions. */}
      {section.require_lesson_order && <Badge variant="outline" className="shrink-0 opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none">In order</Badge>}
      {/* Keeps room for the actions shown over the row's end. */}
      <span aria-hidden="true" className={cn("h-8 shrink-0", ops.writable ? "w-16" : "w-8")} />
      <span data-row-menu="" className={REVEAL}>{ops.writable && <AddMenu label={`Add to ${section.name}`} onAdd={kind => kind === "lesson" ? ops.onAddLesson(section.id) : ops.onAddSection(section.id)} />}<DropdownMenu>
        <Tooltip delayDuration={500}>
          <TooltipTrigger asChild><DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground data-[state=open]:text-foreground" aria-label={`Actions for ${section.name}`}><HugeiconsIcon icon={MoreHorizontalIcon} strokeWidth={1.5} /></Button>
          </DropdownMenuTrigger></TooltipTrigger>
          <TooltipContent>Actions</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-fit" onCloseAutoFocus={closeMenu}><SectionItems menu="dropdown" section={section} ops={ops} onPickArtwork={onPickArtwork} /></DropdownMenuContent>
      </DropdownMenu></span>
    </div>
    </ContextMenuTrigger><ContextMenuContent data-row-menu="" onCloseAutoFocus={closeMenu}><SectionItems menu="context" section={section} ops={ops} onPickArtwork={onPickArtwork} /></ContextMenuContent></ContextMenu>
    {Array.isArray(children) && children.length > 0 && <ol aria-label={section.name}>{children}</ol>}
  </li>;
}

/** Who may rename a section may also change its artwork. */
const sectionEditable = (section: CurriculumSection, ops: CurriculumOps) => ops.writable && (ops.manager || section.created_by === ops.userId);

/**
 * The section's leading mark: its artwork tile when it has one, otherwise the folder. Editors open the compact picker
 * from the tile or from the section's menu, where the folder anchors it.
 */
function SectionArt({ section, open, ops, picking, onPicking }: { section: CurriculumSection; open: boolean; ops: CurriculumOps; picking: boolean; onPicking: (open: boolean) => void }) {
  const artwork = findArtwork(section.artwork) ? section.artwork : null;
  // The folder takes the tile's place and width, so section names line up with or without artwork.
  const folder = <span className="grid size-7 shrink-0 place-items-center"><HugeiconsIcon icon={open ? FolderOpenIcon : Folder01Icon} strokeWidth={1.5} className="size-4 text-muted-foreground" aria-hidden="true" /></span>;
  const tile = (className?: string) => <ArtworkArt artwork={artwork} color={section.artwork_color} variant="tile" className={cn("size-7 shrink-0 rounded-md", className)} />;
  if (!sectionEditable(section, ops)) return artwork ? tile() : folder;
  const value: ArtworkChoice = { artwork, color: artwork ? section.artwork_color : null };
  const label = `Artwork for ${section.name}`;
  return (
    <ArtworkTilePicker value={value} open={picking} onOpenChange={onPicking}
      onChange={next => { if (next.artwork !== value.artwork || next.color !== value.color) ops.onArtwork(section, next); }}>
      {artwork
        ? <span data-row-menu="" className="flex shrink-0">
          <Tooltip delayDuration={500}>
            <TooltipTrigger asChild>
              <button type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={picking} onClick={() => onPicking(!picking)}
                className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background">{tile()}</button>
            </TooltipTrigger>
            <TooltipContent>Change artwork</TooltipContent>
          </Tooltip>
        </span>
        : <span className="flex shrink-0">{folder}</span>}
    </ArtworkTilePicker>
  );
}

/** A lesson's own artwork, which sets it apart from the sections it otherwise follows; it is changed in the editor. */
function LessonArt({ lesson }: { lesson: ContentLesson }) {
  if (!findArtwork(lesson.artwork)) return null;
  return <ArtworkArt artwork={lesson.artwork} color={lesson.artwork_color ?? null} variant="tile" className="size-7 shrink-0 rounded-md" />;
}

/** A section's actions, the same in its Actions button and right-click menu. */
function SectionItems({ menu, section, ops, onPickArtwork }: { menu: "context" | "dropdown"; section: CurriculumSection; ops: CurriculumOps; onPickArtwork: () => void }) {
  const Item: typeof ContextMenuItem = menu === "context" ? ContextMenuItem : DropdownMenuItem;
  const Separator: typeof ContextMenuSeparator = menu === "context" ? ContextMenuSeparator : DropdownMenuSeparator;
  const CheckboxItem: typeof ContextMenuCheckboxItem = menu === "context" ? ContextMenuCheckboxItem : DropdownMenuCheckboxItem;
  const renamable = sectionEditable(section, ops);
  return <>
    <Item onSelect={() => ops.onScope(section)}><HugeiconsIcon icon={CenterFocusIcon} strokeWidth={1.5} />Show only this section</Item>
    {ops.writable && <>
      <Separator />
      {/* The Actions button has the Add button beside it; right-click keeps everything in one menu. */}
      {menu === "context" && <>
        <Item onSelect={() => ops.onAddLesson(section.id)}><HugeiconsIcon icon={FileAddIcon} strokeWidth={1.5} />New lesson here</Item>
        <Item onSelect={() => ops.onAddSection(section.id)}><HugeiconsIcon icon={FolderAddIcon} strokeWidth={1.5} />New section here</Item>
      </>}
      <Item onSelect={() => ops.onPlace(section)}><HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} />Move a lesson here</Item>
    </>}
    {(renamable || (ops.writable && ops.manager)) && <Separator />}
    {renamable && <Item onSelect={() => ops.onRename(section)}><HugeiconsIcon icon={Edit02Icon} strokeWidth={1.5} />Rename</Item>}
    {renamable && <Item onSelect={onPickArtwork}><HugeiconsIcon icon={Image01Icon} strokeWidth={1.5} />{findArtwork(section.artwork) ? "Change artwork" : "Add artwork"}</Item>}
    {ops.writable && ops.manager && <CheckboxItem checked={section.require_lesson_order} onCheckedChange={checked => ops.onRequireOrder(section, checked === true)}>Require lesson order</CheckboxItem>}
  </>;
}

function LessonRow({ lesson, optional, ...props }: RowProps & { lesson: ContentLesson; optional: boolean }) {
  const { shown } = props;
  const renaming = props.ops.editing?.kind === "rename" && props.ops.editing.id === lesson.id;
  const { handlers, marker } = useRow({ ...props, drag: props.drag && !renaming });
  const schedule = shown.schedules[lesson.id];
  const labels = shown.labels.filter(label => shown.labelIds[lesson.id]?.includes(label.id));
  const href = shown.href(lesson.id);
  const typed = !!lesson.draft.typeId && shown.types.some(type => type.id === lesson.draft.typeId);
  const hasArt = !!findArtwork(lesson.artwork);
  return <li className="rise-in" style={rise(props.step)}>
    <LessonMenu lesson={lesson} href={href} actions={shown.menu}>
      <div {...handlers} style={indent(props.depth, true)} data-selected={props.selected || undefined}
        onClick={event => { if (props.selected && !pickOf(event) && event.currentTarget.contains(event.target as globalThis.Node) && !(event.target as HTMLElement).closest("[data-row-menu]")) props.onPick("single"); }}
        className={cn(ROW, hasArt ? "py-2" : "py-1.5", props.cut && "opacity-50", props.drag && "cursor-grab active:cursor-grabbing", props.selected ? "bg-primary/10" : "hover:bg-muted/40 focus-visible:bg-muted/40", lesson.state === "archived" && "text-muted-foreground")}>
        {marker}
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <LessonArt lesson={lesson} />
          {/* With artwork at the start, the status dot moves to the title's end. */}
          {!hasArt && <LessonStatusSquare lesson={lesson} />}
          <Path path={props.path} />
          {renaming ? <NameInput label={`Rename ${lesson.draft.title}`} initial={lesson.draft.title} ops={props.ops} />
            // A plain click opens the lesson's sheet; modified and middle clicks still open the editor in a new tab.
            : <Link href={href} draggable={false} dir="auto" className="truncate text-sm font-medium outline-none hover:underline focus-visible:underline"
              onClick={event => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); shown.menu.onSheet(lesson, event.currentTarget, "overview"); }}>{lesson.draft.title}</Link>}
          {hasArt && <LessonStatusSquare lesson={lesson} />}
          <span className="hidden shrink-0 items-center gap-1.5 sm:flex">
            {optional && <Badge variant="secondary">Optional review</Badge>}
            <LessonClassBadges value={lesson.draft} types={shown.types} />
            {typed && labels.length > 0 && <Separator orientation="vertical" className="h-4 data-vertical:self-auto" />}
            {lesson.planned_publication_date && !lesson.published_revision && <Badge variant="outline">Planned {format(parseISO(lesson.planned_publication_date), "MMM d")}</Badge>}
            {schedule?.state === "pending" && <Badge variant="outline">Scheduled {formatAcademyRelative(schedule.scheduledFor)}</Badge>}
            {schedule?.state === "stopped" && <Badge variant="destructive">Publication stopped</Badge>}
            <LabelOverflow labels={labels} />
          </span>
        </span>
        {/* Keeps room for the actions shown over the row's end. */}
        <span aria-hidden="true" className="size-8 shrink-0" />
        <span data-row-menu="" className={REVEAL}><LessonActions lesson={lesson} href={href} actions={shown.menu} /></span>
      </div>
    </LessonMenu>
  </li>;
}

/**
 * Menus that open an inline row hand focus to its input as they close. The input mounts while the closing menu still
 * traps focus, so focusing it on mount alone doesn't stick.
 */
const focusName = (event: Event) => {
  const input = document.querySelector<HTMLInputElement>("[data-curriculum-name]");
  if (input) { event.preventDefault(); input.focus(); input.select(); }
};

/** Adds a lesson or section in place, at the end of a program or section. */
export function AddMenu({ label, onAdd }: { label: string; onAdd: (kind: "lesson" | "section") => void }) {
  return <DropdownMenu>
    <Tooltip delayDuration={500}>
      <TooltipTrigger asChild><DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground data-[state=open]:text-foreground" aria-label={label}><HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} /></Button>
      </DropdownMenuTrigger></TooltipTrigger>
      <TooltipContent>Add</TooltipContent>
    </Tooltip>
    <DropdownMenuContent align="end" className="w-fit" onCloseAutoFocus={focusName}>
      <DropdownMenuItem onSelect={() => onAdd("lesson")}><HugeiconsIcon icon={FileAddIcon} strokeWidth={1.5} />New lesson</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onAdd("section")}><HugeiconsIcon icon={FolderAddIcon} strokeWidth={1.5} />New section</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

/** A new lesson or section being named at the end of its list. */
function DraftRow({ kind, depth, ops }: { kind: "lesson" | "section"; depth: number; ops: CurriculumOps }) {
  // Laid out like the row it becomes: a section's folder, or a lesson's draft square.
  return <li><div style={indent(depth)} className={cn(ROW, kind === "lesson" && "py-2.5")}>
    {kind === "section" ? <HugeiconsIcon icon={Folder01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      : <LessonStatusSquare lesson={{ state: "draft", version: 0, published_version: 0, review_requested_at: null }} />}
    <NameInput label={kind === "section" ? "New section name" : "New lesson title"} placeholder={kind === "section" ? "Section name" : "Lesson title"} ops={ops} />
  </div></li>;
}

/** Enter or leaving saves (switching to another tab or window doesn't count, and focus returns here); Escape, or leaving it empty or unchanged, cancels. A refused save keeps the text. */
function NameInput({ label, placeholder, initial = "", ops }: { label: string; placeholder?: string; initial?: string; ops: CurriculumOps }) {
  const [value, setValue] = useState(initial), [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null), settled = useRef(false);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  async function commit() {
    const name = value.trim();
    if (busy || settled.current) return;
    if (!name || name === initial) { settled.current = true; ops.onCancel(); return; }
    setBusy(true);
    if (await ops.onCommit(name)) { settled.current = true; return; }
    setBusy(false);
    requestAnimationFrame(() => input.current?.focus());
  }
  return <Input ref={input} data-curriculum-name="" variant="line" dir="auto" aria-label={label} placeholder={placeholder} maxLength={200} value={value} disabled={busy}
    className="-ms-1 h-5 min-w-0 flex-1 py-0 text-sm font-medium" onChange={event => setValue(event.target.value)} onBlur={() => { if (document.hasFocus()) void commit(); }}
    onKeyDown={event => {
      if (event.key === "Enter") { event.preventDefault(); void commit(); }
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); settled.current = true; ops.onCancel(); }
    }} />;
}

