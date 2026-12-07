import { useEffect, useState, type DragEvent, type FocusEvent, type ReactNode } from "react";
import { format, parseISO } from "date-fns";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon, ArrowDown01Icon, ArrowMoveDownRightIcon, ArrowMoveUpLeftIcon, ArrowRight01Icon, ArrowUp01Icon, Cancel01Icon, CenterFocusIcon,
  Edit02Icon, FileAddIcon, Folder01Icon, FolderAddIcon, FolderOpenIcon, MoreHorizontalIcon, SquareLock02Icon,
} from "@hugeicons/core-free-icons";
import { formatAcademyRelative } from "@/lib/academy-time";
import { cn } from "@/lib/utils";
import { LabelOverflow, type Label } from "@/modules/labels";
import { ActionBar, ActionBarSeparator } from "@/components/ui/action-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ContentWorkspace } from "../data";
import type { LessonType } from "../fields";
import { dropDestination, findNode, keyboardMove, lessonCount, type CurriculumNode, type CurriculumSection, type Destination, type DropZone } from "../curriculum";
import type { ContentLesson } from "../types";
import { LessonClassBadges } from "./class-badges";
import { LessonActions, LessonMenu, type LessonMenuActions } from "./menu";
import { LessonStatusSquare } from "./status-square";

export type Node = CurriculumNode<ContentLesson>;
/** What the tree can ask its page to do. The database decides permission; these only hide what can't succeed. */
export type CurriculumOps = {
  writable: boolean; manager: boolean; userId: string;
  canMove: (node: Node) => boolean;
  onMove: (node: Node, to: Destination) => void;
  onAddLesson: (parentId: string | null) => void;
  onAddSection: (parentId: string | null) => void;
  onPlace: (section: CurriculumSection) => void;
  onRename: (section: CurriculumSection) => void;
  onRequireOrder: (section: CurriculumSection, required: boolean) => void;
  onScope: (section: CurriculumSection) => void;
};
type Shown = { labels: Label[]; labelIds: Record<string, string[]>; types: LessonType[]; schedules: ContentWorkspace["schedules"]; href: (lessonId: string) => string; menu: LessonMenuActions };

const ROW = "group/row relative flex min-h-10 items-center gap-2 pe-2 outline-none transition-colors";
const indent = (depth: number) => ({ paddingInlineStart: `${0.75 + depth * 1.25}rem` });

/**
 * One program's curriculum as compact rows. Rows drag like the material editor's: onto a row's top or bottom edge to
 * place it beside, onto a section's middle to move it inside. A selected row moves with the arrow keys (← out of its
 * section, → into the section above) or the action bar. `results` replaces the tree with search matches and their paths.
 */
export function CurriculumTree({ title, nodes, tree, results, ops, shown, actions }: {
  title: string; nodes: Node[]; tree: Node[]; results: { node: Node; path: string[] }[] | null; ops: CurriculumOps; shown: Shown; actions?: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [dragged, setDragged] = useState<Node | null>(null);
  const [selectedId, setSelected] = useState<string | null>(null);
  const selected = selectedId && !results ? findNode(tree, selectedId) : undefined;
  const movable = selected && ops.canMove(selected) ? selected : undefined;
  const move = (node: Node, to: Destination | null) => { if (to) ops.onMove(node, to); };
  useEffect(() => {
    if (!movable) return;
    const keys = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable=true], [role=dialog], [role=menu], [role=listbox]")) return;
      if (event.key === "Escape") { setSelected(null); return; }
      const direction = ({ ArrowUp: "up", ArrowDown: "down", ArrowLeft: "out", ArrowRight: "in" } as const)[event.key as "ArrowUp"];
      if (!direction) return;
      event.preventDefault();
      move(movable, keyboardMove(tree, movable.id, direction));
      // The moved row re-renders elsewhere; keep keyboard focus on it.
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-curriculum-row="${movable.id}"]`)?.focus());
    };
    const outside = (event: PointerEvent) => { if (!(event.target as HTMLElement).closest("[data-curriculum-row], [data-curriculum-bar], [role=dialog], [role=menu]")) setSelected(null); };
    document.addEventListener("keydown", keys); document.addEventListener("pointerdown", outside);
    return () => { document.removeEventListener("keydown", keys); document.removeEventListener("pointerdown", outside); };
  });
  const drop = (target: Node, zone: DropZone) => { const source = dragged; setDragged(null); if (source) move(source, dropDestination(tree, source.id, target.id, zone)); };
  const row = (node: Node, depth: number, path?: string[]): ReactNode => {
    const open = !collapsed.has(node.id);
    const props = { node, depth, path, selected: selected?.id === node.id, dragged, ops, shown,
      drag: !results && ops.canMove(node), onSelect: () => setSelected(node.id), onDragStart: () => setDragged(node), onDragEnd: () => setDragged(null), onDrop: (zone: DropZone) => drop(node, zone) };
    if (node.kind === "lesson") return <LessonRow key={node.id} {...props} lesson={node.lesson} optional={node.optionalReview} />;
    return <SectionRow key={node.id} {...props} section={node.section} count={lessonCount(node)} open={open}
      onToggle={() => setCollapsed(current => { const next = new Set(current); if (open) next.add(node.id); else next.delete(node.id); return next; })}>
      {!results && open && node.children.map(child => row(child, depth + 1))}
    </SectionRow>;
  };
  const position = selected && (() => { const list = selected.parentId ? (findNode(tree, selected.parentId) as Extract<Node, { kind: "section" }>).children : tree; return { index: list.findIndex(n => n.id === selected.id), list }; })();
  return <section aria-label={title} className="flex flex-col gap-1.5">
    <div className="flex min-h-8 items-center justify-between gap-2">
      <h2 className="truncate text-sm font-medium">{title}</h2>
      {actions}
    </div>
    <ol aria-label={`${title} curriculum`} className="overflow-hidden rounded-lg bg-card [&_li+li]:border-t [&_li+li]:border-border/60 [&_ol]:border-t [&_ol]:border-border/60">
      {results ? results.map(({ node, path }) => row(node, 0, path)) : nodes.map(node => row(node, 0))}
    </ol>
    {movable && position && <ActionBar aria-label="Selected row" data-curriculum-bar="" className="max-sm:sticky max-sm:bottom-2 max-sm:left-auto max-sm:max-w-full max-sm:flex-nowrap max-sm:self-center max-sm:translate-x-0">
      <span className="flex min-w-0 max-w-56 items-center gap-2 px-2" aria-live="polite">
        <HugeiconsIcon icon={movable.kind === "section" ? Folder01Icon : FileAddIcon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span dir="auto" className="truncate font-medium">{movable.kind === "section" ? movable.section.name : movable.lesson.draft.title}</span>
      </span>
      <ActionBarSeparator />
      <BarButton label="Move up" keys="↑" icon={ArrowUp01Icon} disabled={position.index === 0} onClick={() => move(movable, keyboardMove(tree, movable.id, "up"))} />
      <BarButton label="Move down" keys="↓" icon={ArrowDown01Icon} disabled={position.index === position.list.length - 1} onClick={() => move(movable, keyboardMove(tree, movable.id, "down"))} />
      <BarButton label="Move out of section" keys="←" icon={ArrowMoveUpLeftIcon} disabled={!movable.parentId} onClick={() => move(movable, keyboardMove(tree, movable.id, "out"))} />
      <BarButton label="Move into section above" keys="→" icon={ArrowMoveDownRightIcon} disabled={position.list[position.index - 1]?.kind !== "section"} onClick={() => move(movable, keyboardMove(tree, movable.id, "in"))} />
      <ActionBarSeparator />
      <Button variant="ghost" size="icon-sm" onClick={() => setSelected(null)} aria-label="Clear selection"><HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} /></Button>
    </ActionBar>}
  </section>;
}

function BarButton({ label, keys, icon, disabled, onClick }: { label: string; keys: string; icon: typeof Add01Icon; disabled: boolean; onClick: () => void }) {
  return <Button variant="ghost" size="icon-sm" aria-label={label} title={`${label} (${keys})`} disabled={disabled} onClick={onClick}><HugeiconsIcon icon={icon} strokeWidth={1.5} /></Button>;
}

type RowProps = {
  node: Node; depth: number; path?: string[]; selected: boolean; drag: boolean; dragged: Node | null; ops: CurriculumOps; shown: Shown;
  onSelect: () => void; onDragStart: () => void; onDragEnd: () => void; onDrop: (zone: DropZone) => void;
};
/** Drag, drop and selection handlers shared by both row kinds, as in the material editor. */
function useRow({ node, drag, dragged, onSelect, onDragStart, onDragEnd, onDrop }: RowProps) {
  const [zone, setZone] = useState<DropZone | null>(null);
  function zoneAt(event: DragEvent): DropZone | null {
    if (!dragged || dragged.id === node.id) return null;
    const box = event.currentTarget.getBoundingClientRect(), y = (event.clientY - box.top) / box.height;
    if (node.kind === "section") return y < 0.25 ? "before" : y > 0.75 ? "after" : "into";
    return y < 0.5 ? "before" : "after";
  }
  const handlers = {
    tabIndex: 0, "data-curriculum-row": node.id, draggable: drag,
    onPointerDown: onSelect, onFocus: (event: FocusEvent) => { if (event.target === event.currentTarget) onSelect(); },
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
  const { handlers, zone, marker } = useRow(props);
  const renamable = ops.writable && (ops.manager || section.created_by === ops.userId);
  return <li>
    <div {...handlers} style={indent(props.depth)} data-selected={props.selected || undefined}
      className={cn(ROW, props.drag && "cursor-grab active:cursor-grabbing", zone === "into" ? "bg-primary/5 ring-1 ring-primary/50 ring-inset" : props.selected ? "bg-primary/10" : "hover:bg-muted/40 focus-visible:bg-muted/40")}>
      {marker}
      <Button variant="ghost" size="icon-xs" className="text-muted-foreground" aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${section.name}`} onClick={onToggle}>
        <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className={cn("transition-transform motion-reduce:transition-none", open && "rotate-90")} />
      </Button>
      <HugeiconsIcon icon={open ? FolderOpenIcon : Folder01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <Path path={props.path} />
        <span dir="auto" className="truncate text-sm font-medium">{section.name}</span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums" aria-label={`${count} ${count === 1 ? "lesson" : "lessons"}`}>{count}</span>
      </span>
      {section.require_lesson_order && <StateIcon icon={SquareLock02Icon} label="Lesson order required" />}
      <DropdownMenu>
        <Tooltip delayDuration={500}>
          <TooltipTrigger asChild><DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground data-[state=open]:text-foreground" aria-label={`Actions for ${section.name}`}><HugeiconsIcon icon={MoreHorizontalIcon} strokeWidth={1.5} /></Button>
          </DropdownMenuTrigger></TooltipTrigger>
          <TooltipContent>Actions</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-fit">
          <DropdownMenuItem onSelect={() => ops.onScope(section)}><HugeiconsIcon icon={CenterFocusIcon} strokeWidth={1.5} />Show only this section</DropdownMenuItem>
          {ops.writable && <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => ops.onAddLesson(section.id)}><HugeiconsIcon icon={FileAddIcon} strokeWidth={1.5} />New lesson here</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => ops.onAddSection(section.id)}><HugeiconsIcon icon={FolderAddIcon} strokeWidth={1.5} />New section here</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => ops.onPlace(section)}><HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} />Move a lesson here</DropdownMenuItem>
          </>}
          {(renamable || (ops.writable && ops.manager)) && <DropdownMenuSeparator />}
          {renamable && <DropdownMenuItem onSelect={() => ops.onRename(section)}><HugeiconsIcon icon={Edit02Icon} strokeWidth={1.5} />Rename</DropdownMenuItem>}
          {ops.writable && ops.manager && <DropdownMenuCheckboxItem checked={section.require_lesson_order} onCheckedChange={checked => ops.onRequireOrder(section, checked === true)}>Require lesson order</DropdownMenuCheckboxItem>}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    {Array.isArray(children) && children.length > 0 && <ol aria-label={section.name}>{children}</ol>}
  </li>;
}

function LessonRow({ lesson, optional, ...props }: RowProps & { lesson: ContentLesson; optional: boolean }) {
  const { shown } = props;
  const { handlers, marker } = useRow(props);
  const schedule = shown.schedules[lesson.id];
  const labels = shown.labels.filter(label => shown.labelIds[lesson.id]?.includes(label.id));
  const href = shown.href(lesson.id);
  return <li>
    <LessonMenu lesson={lesson} href={href} actions={shown.menu}>
      <div {...handlers} style={indent(props.depth)} data-selected={props.selected || undefined}
        className={cn(ROW, "ps-3", props.drag && "cursor-grab active:cursor-grabbing", props.selected ? "bg-primary/10" : "hover:bg-muted/40 focus-visible:bg-muted/40", lesson.state === "archived" && "text-muted-foreground")}>
        {marker}
        {/* Lines up with a section's expand button. */}
        <span aria-hidden="true" className="size-6 shrink-0" />
        <LessonStatusSquare lesson={lesson} />
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <Path path={props.path} />
          <Link href={href} draggable={false} dir="auto" className="truncate text-sm outline-none hover:underline focus-visible:underline">{lesson.draft.title}</Link>
        </span>
        <span className="hidden shrink-0 items-center gap-1.5 sm:flex">
          {optional && <Badge variant="secondary">Optional review</Badge>}
          <LessonClassBadges value={lesson.draft} types={shown.types} />
          {lesson.planned_publication_date && !lesson.published_revision && <Badge variant="outline">Planned {format(parseISO(lesson.planned_publication_date), "MMM d")}</Badge>}
          {schedule?.state === "pending" && <Badge variant="outline">Scheduled {formatAcademyRelative(schedule.scheduledFor)}</Badge>}
          {schedule?.state === "stopped" && <Badge variant="destructive">Publication stopped</Badge>}
          <LabelOverflow labels={labels} />
        </span>
        <LessonActions lesson={lesson} href={href} actions={shown.menu} />
      </div>
    </LessonMenu>
  </li>;
}

function StateIcon({ icon, label }: { icon: typeof Add01Icon; label: string }) {
  return <Tooltip delayDuration={500}><TooltipTrigger asChild>
    <span role="img" aria-label={label} className="flex size-6 shrink-0 items-center justify-center text-muted-foreground"><HugeiconsIcon icon={icon} strokeWidth={1.5} className="size-4" aria-hidden="true" /></span>
  </TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>;
}
