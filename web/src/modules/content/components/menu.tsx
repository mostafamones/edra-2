import type { ReactElement } from "react";
import { RowActionsMenu, RowContextMenu, rowMenuParts, type RowMenuControls } from "@/components/shared/row-menu";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { Archive02Icon, ArchiveRestoreIcon, Calendar03Icon, Clock01Icon, Copy01Icon, Edit02Icon, Image01Icon, LinkSquare02Icon, ViewIcon } from "@hugeicons/core-free-icons";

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
  /** Opens the lesson's artwork picker (in the editor); `hasArtwork` says whether it has its own artwork. */
  onArtwork?: (lesson: ContentLesson) => void;
  hasArtwork?: (lesson: ContentLesson) => boolean;
};

type Props = { lesson: ContentLesson; href: string; actions: LessonMenuActions };

/** The one set of actions in both menus: the editor (and artwork, chosen there), what this page can do, organizing, then publishing and copying, and archiving last. */
function Items({ lesson, href, actions, menu, openerRef, openingRef }: Props & RowMenuControls) {
  const { Item, Separator, CheckboxItem } = rowMenuParts(menu);
  const optional = actions.optionalReview?.(lesson);
  const { writable, manager, onClone, onArchive, onRestore, onManageLabels } = actions;
  const archived = lesson.state === "archived";
  const sheet = (tab: LessonSheetTab) => { openingRef.current = true; actions.onSheet(lesson, openerRef.current, tab); };
  const editable = writable && canEditLesson(lesson, actions.userId, manager);
  const next = lessonAction(lesson, { editable, manager, changed: lesson.version !== lesson.published_version });
  const lifecycle = writable && manager;
  const publishFirst = next === "version" && manager;
  const publishing = (next && (next !== "version" || manager)) || (writable && lesson.state === "published");
  return (
    <>
      {/* Going to the editor first, including to choose artwork there. */}
      <Item asChild><Link href={href}><HugeiconsIcon icon={LinkSquare02Icon} strokeWidth={1.5} />Open editor</Link></Item>
      {editable && !archived && actions.onArtwork && <Item onSelect={() => { openingRef.current = true; actions.onArtwork!(lesson); }}><HugeiconsIcon icon={Image01Icon} strokeWidth={1.5} />{actions.hasArtwork?.(lesson) ? "Change artwork" : "Add artwork"}</Item>}
      <Separator />
      {/* What happens on this page: the lesson sheet and renaming in place. The title field takes focus, so the menu doesn't return it. */}
      <Item onSelect={() => sheet("overview")}><HugeiconsIcon icon={ViewIcon} strokeWidth={1.5} />Overview</Item>
      {editable && !archived && actions.onRename && <Item onSelect={() => { openingRef.current = true; actions.onRename!(lesson); }}><HugeiconsIcon icon={Edit02Icon} strokeWidth={1.5} />Rename</Item>}
      <Item onSelect={() => sheet("history")}><HugeiconsIcon icon={Clock01Icon} strokeWidth={1.5} />Version history</Item>
      <Separator />
      {/* Organizing: the type follows the draft's edit rules; labels are organizational metadata, available on archived and closed-year lessons too. */}
      {editable && !archived && <ClassifySubmenus menu={menu} academyId={actions.academyId} value={lesson.draft} onChange={change => actions.onClassify(lesson, change)} />}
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
      {publishing && <Separator />}
      {/* Before a lesson's first publication, managers publish it now or schedule it; saving versions stays in History. */}
      {publishFirst && <Item onSelect={() => { openingRef.current = true; actions.onAction(lesson, "publish", openerRef.current); }}><HugeiconsIcon icon={LESSON_ACTIONS.publish.icon} strokeWidth={1.5} />Publish lesson</Item>}
      {publishFirst && <Item onSelect={() => { openingRef.current = true; actions.onSchedule(lesson, openerRef.current); }}><HugeiconsIcon icon={Calendar03Icon} strokeWidth={1.5} />Schedule</Item>}
      {next && next !== "version" && <Item onSelect={() => { openingRef.current = next === "publish"; actions.onAction(lesson, next, openerRef.current); }}><HugeiconsIcon icon={LESSON_ACTIONS[next].icon} strokeWidth={1.5} />{LESSON_ACTIONS[next].label}</Item>}
      {/* Only published lessons can be copied. */}
      {writable && lesson.state === "published" && (
        <Item onSelect={() => { openingRef.current = true; onClone(lesson, openerRef.current); }}><HugeiconsIcon icon={Copy01Icon} strokeWidth={1.5} />Clone</Item>
      )}
      {/* Archiving stands apart at the end. */}
      {lifecycle && <Separator />}
      {lifecycle && (archived
        ? <Item onSelect={() => onRestore(lesson)}><HugeiconsIcon icon={ArchiveRestoreIcon} strokeWidth={1.5} />Restore as draft</Item>
        : <Item variant="destructive" onSelect={() => { openingRef.current = true; onArchive(lesson, openerRef.current); }}><HugeiconsIcon icon={Archive02Icon} strokeWidth={1.5} />Archive</Item>)}
    </>
  );
}

/** Right-click (or the Menu key) on a card. */
export function LessonMenu({ lesson, href, actions, children }: Props & { children: ReactElement }) {
  return <RowContextMenu items={controls => <Items lesson={lesson} href={href} actions={actions} {...controls} />}>{children}</RowContextMenu>;
}

/** The same actions from a card's Actions button. */
export function LessonActions({ lesson, href, actions }: Props) {
  return <RowActionsMenu label={`Actions for ${lesson.draft.title}`} className="w-fit" items={controls => <Items lesson={lesson} href={href} actions={actions} {...controls} />} />;
}
