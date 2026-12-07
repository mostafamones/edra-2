import { useRef, type ReactElement, type RefObject } from "react";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { Archive02Icon, ArchiveRestoreIcon, Edit02Icon, Calendar03Icon, Clock01Icon, Copy01Icon, LinkSquare02Icon, MoreHorizontalIcon, PencilEdit01Icon, ViewIcon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuCheckboxItem, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { LabelsSubmenu } from "@/modules/labels";
import { canEditLesson, type ContentLesson } from "../types";
import type { ClassifyChange } from "../fields";
import { ClassifySubmenus } from "./classify-menu";
import { LESSON_ACTIONS, lessonAction, type LessonAction } from "./lesson-action";

export type LessonSheetTab = "overview" | "edit" | "history";

/** What a card's menus can do. `writable` means the lesson's year is open; `manager` is display-only, the database decides. `onManageLabels` is set only for label managers. */
export type LessonMenuActions = {
  academyId: string;
  labelIds: Record<string, string[]>;
  onApplyLabel: (lesson: ContentLesson, labelId: string, applied: boolean) => void;
  onManageLabels?: (opener: HTMLElement | null) => void;
  /** Sets the lesson's type on its working draft. */
  onClassify: (lesson: ContentLesson, change: ClassifyChange) => void;
  writable: boolean;
  manager: boolean;
  userId: string;
  onAction: (lesson: ContentLesson, action: LessonAction, opener: HTMLElement | null) => void;
  onSchedule: (lesson: ContentLesson, opener: HTMLElement | null) => void;
  onClone: (lesson: ContentLesson, opener: HTMLElement | null) => void;
  onArchive: (lesson: ContentLesson, opener: HTMLElement | null) => void;
  onRestore: (lesson: ContentLesson) => void;
  onSheet: (lesson: ContentLesson, opener: HTMLElement | null, tab: LessonSheetTab) => void;
  /** Renames the lesson in place, where its row can show a title field. */
  onRename?: (lesson: ContentLesson) => void;
  /** Curriculum placement: whether Require lesson order skips the lesson. Undefined where the lesson isn't placed. */
  optionalReview?: (lesson: ContentLesson) => boolean | undefined;
  onOptionalReview?: (lesson: ContentLesson, optional: boolean) => void;
};

type Props = { lesson: ContentLesson; href: string; actions: LessonMenuActions };

/** The one set of actions in both menus: the lesson sheet and editor, its field, type and labels, then publishing, cloning and archiving. */
function Items({ lesson, href, actions, menu, openerRef, openingRef }: Props & {
  menu: "context" | "dropdown"; openerRef: RefObject<HTMLElement | null>; openingRef: RefObject<boolean>;
}) {
  const Item: typeof ContextMenuItem = menu === "context" ? ContextMenuItem : DropdownMenuItem;
  const Separator: typeof ContextMenuSeparator = menu === "context" ? ContextMenuSeparator : DropdownMenuSeparator;
  const CheckboxItem: typeof ContextMenuCheckboxItem = menu === "context" ? ContextMenuCheckboxItem : DropdownMenuCheckboxItem;
  const optional = actions.optionalReview?.(lesson);
  const { writable, manager, onClone, onArchive, onRestore, onManageLabels } = actions;
  const archived = lesson.state === "archived";
  const sheet = (tab: LessonSheetTab) => { openingRef.current = true; actions.onSheet(lesson, openerRef.current, tab); };
  const editable = writable && canEditLesson(lesson, actions.userId, manager);
  const next = lessonAction(lesson, { editable, manager, changed: lesson.version !== lesson.published_version });
  const lifecycle = writable && manager;
  const publishFirst = next === "version" && manager;
  return (
    <>
      {/* The lesson sheet's pages, then the full editor. */}
      <Item onSelect={() => sheet("overview")}><HugeiconsIcon icon={ViewIcon} strokeWidth={1.5} />Overview</Item>
      {/* The title field takes focus, so the menu doesn't return it. */}
      {editable && !archived && actions.onRename && <Item onSelect={() => { openingRef.current = true; actions.onRename!(lesson); }}><HugeiconsIcon icon={Edit02Icon} strokeWidth={1.5} />Rename</Item>}
      <Item onSelect={() => sheet("edit")}><HugeiconsIcon icon={PencilEdit01Icon} strokeWidth={1.5} />Edit details</Item>
      <Item onSelect={() => sheet("history")}><HugeiconsIcon icon={Clock01Icon} strokeWidth={1.5} />Version history</Item>
      <Item asChild><Link href={href}><HugeiconsIcon icon={LinkSquare02Icon} strokeWidth={1.5} />Open editor</Link></Item>
      <Separator />
      {/* The type is part of the draft, so it follows the draft's edit rules. */}
      {editable && !archived && <ClassifySubmenus menu={menu} academyId={actions.academyId} value={lesson.draft} onChange={change => actions.onClassify(lesson, change)} />}
      {/* Labels are organizational metadata: available on archived and closed-year lessons too. */}
      <LabelsSubmenu menu={menu} academyId={actions.academyId} domain="content" applied={actions.labelIds[lesson.id] ?? []}
        onApply={(labelId, applied) => actions.onApplyLabel(lesson, labelId, applied)}
        onManage={onManageLabels && (() => {
          openingRef.current = true;
          const opener = openerRef.current;
          // Open after the menu has closed, so its dismissal cannot close the editor.
          requestAnimationFrame(() => onManageLabels(opener));
        })} />
      {/* A placement setting read by playback order, so managers own it like publication. */}
      {writable && manager && optional !== undefined && actions.onOptionalReview && <CheckboxItem checked={optional} onCheckedChange={checked => actions.onOptionalReview!(lesson, checked === true)}>Optional review</CheckboxItem>}
      {((next && (next !== "version" || manager)) || lifecycle || (writable && lesson.state === "published")) && <Separator />}
      {/* Before a lesson's first publication, managers publish it now or schedule it; saving versions stays in History. */}
      {publishFirst && <Item onSelect={() => { openingRef.current = true; actions.onAction(lesson, "publish", openerRef.current); }}><HugeiconsIcon icon={LESSON_ACTIONS.publish.icon} strokeWidth={1.5} />Publish lesson</Item>}
      {publishFirst && <Item onSelect={() => { openingRef.current = true; actions.onSchedule(lesson, openerRef.current); }}><HugeiconsIcon icon={Calendar03Icon} strokeWidth={1.5} />Schedule</Item>}
      {next && next !== "version" && <Item onSelect={() => { openingRef.current = next === "publish"; actions.onAction(lesson, next, openerRef.current); }}><HugeiconsIcon icon={LESSON_ACTIONS[next].icon} strokeWidth={1.5} />{LESSON_ACTIONS[next].label}</Item>}
      {/* Only published lessons can be copied. */}
      {writable && lesson.state === "published" && (
        <Item onSelect={() => { openingRef.current = true; onClone(lesson, openerRef.current); }}><HugeiconsIcon icon={Copy01Icon} strokeWidth={1.5} />Clone</Item>
      )}
      {lifecycle && (archived
        ? <Item onSelect={() => onRestore(lesson)}><HugeiconsIcon icon={ArchiveRestoreIcon} strokeWidth={1.5} />Restore as draft</Item>
        : <Item variant="destructive" onSelect={() => { openingRef.current = true; onArchive(lesson, openerRef.current); }}><HugeiconsIcon icon={Archive02Icon} strokeWidth={1.5} />Archive</Item>)}
    </>
  );
}

/** Right-click (or the Menu key) on a card. */
export function LessonMenu({ lesson, href, actions, children }: Props & { children: ReactElement }) {
  const opening = useRef(false);
  const trigger = useRef<HTMLSpanElement>(null);
  return (
    <ContextMenu>
      <ContextMenuTrigger ref={trigger} asChild tabIndex={0} onKeyDown={(event) => {
        if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
        event.preventDefault();
        const rect = event.currentTarget.getBoundingClientRect();
        event.currentTarget.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: rect.left + 16, clientY: rect.top + 16 }));
      }}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent onCloseAutoFocus={(event) => { if (opening.current) { event.preventDefault(); opening.current = false; } }}>
        <Items lesson={lesson} href={href} actions={actions} menu="context" openerRef={trigger} openingRef={opening} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The same actions from a card's Actions button. */
export function LessonActions({ lesson, href, actions }: Props) {
  const opening = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <DropdownMenu>
      <Tooltip delayDuration={500}>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button ref={trigger} variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground data-[state=open]:text-foreground" aria-label={`Actions for ${lesson.draft.title}`}>
              <HugeiconsIcon icon={MoreHorizontalIcon} strokeWidth={1.5} />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Actions</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-fit" onCloseAutoFocus={(event) => { if (opening.current) { event.preventDefault(); opening.current = false; } }}>
        <Items lesson={lesson} href={href} actions={actions} menu="dropdown" openerRef={trigger} openingRef={opening} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
