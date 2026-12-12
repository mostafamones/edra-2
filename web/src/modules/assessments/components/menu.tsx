import type { ReactElement } from "react";
import { RowActionsMenu, RowContextMenu, rowMenuParts, type RowMenuControls } from "@/components/shared/row-menu";
import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { Archive02Icon, CheckListIcon, LinkSquare02Icon, LockIcon, PencilEdit01Icon, ViewIcon } from "@hugeicons/core-free-icons";

import { LabelsSubmenu } from "@/modules/labels";
import type { LifecycleAction } from "../lifecycle";
import type { AssessmentListItem, AssessmentRow } from "../types";

export type SheetTab = "edit" | "summary" | "questions" | "students" | "mark";
export type AssessmentEditHandler = (row: AssessmentRow, opener: HTMLElement | null, tab: SheetTab) => void;
/** What a row or card's menus can do. `onManageLabels` is set only for label managers, `onLifecycle` for academy managers in an open year. */
export type RowActions = {
  academyId: string;
  onEdit: AssessmentEditHandler;
  onApplyLabel: (item: AssessmentListItem, labelId: string, applied: boolean) => Promise<void>;
  onManageLabels?: (opener: HTMLElement | null) => void;
  onLifecycle?: (row: AssessmentRow, action: LifecycleAction, opener: HTMLElement | null) => void;
};

type Props = { row: AssessmentRow; actions: RowActions };

/** The one set of actions in both menus: Edit, Overview, Mark (all in the edit sheet) and Labels, the type's own editor, then Close and Archive. */
function Items({ row, actions, menu, openerRef, openingRef }: Props & RowMenuControls) {
  const { item } = row;
  const { onEdit, onManageLabels, onLifecycle } = actions;
  const { Item, Separator } = rowMenuParts(menu);
  const archived = item.status === "archived";
  const open = (tab: SheetTab) => { openingRef.current = true; onEdit(row, openerRef.current, tab); };
  const change = (action: LifecycleAction) => { openingRef.current = true; onLifecycle?.(row, action, openerRef.current); };
  // Assignments close from Active; exams only while their window is open.
  const closable = item.status === (item.type === "assignment" ? "active" : "open");
  return (
    <>
      <Item disabled={archived} onSelect={() => open("edit")}><HugeiconsIcon icon={PencilEdit01Icon} strokeWidth={1.5} />Edit</Item>
      <Item onSelect={() => open("summary")}><HugeiconsIcon icon={ViewIcon} strokeWidth={1.5} />Overview</Item>
      {!archived && item.status !== "preparing" && <Item onSelect={() => open("mark")}><HugeiconsIcon icon={CheckListIcon} strokeWidth={1.5} />Mark</Item>}
      {/* Labels are organizational metadata: available on archived and closed-year assessments too. */}
      <LabelsSubmenu menu={menu} academyId={actions.academyId} domain="assessments" applied={item.labels.map((label) => label.id)}
        onApply={(labelId, applied) => void actions.onApplyLabel(item, labelId, applied)}
        onManage={onManageLabels && (() => {
          openingRef.current = true;
          const opener = openerRef.current;
          // Open after the menu has closed, so its dismissal cannot close the editor.
          requestAnimationFrame(() => onManageLabels(opener));
        })} />
      <Separator />
      <Item asChild disabled={archived}>
        <Link href={`${row.href}/edit`}><HugeiconsIcon icon={LinkSquare02Icon} strokeWidth={1.5} />Open editor</Link>
      </Item>
      {onLifecycle && !archived && (
        <>
          <Separator />
          {closable && <Item onSelect={() => change("close")}><HugeiconsIcon icon={LockIcon} strokeWidth={1.5} />Close</Item>}
          <Item variant="destructive" onSelect={() => change("archive")}><HugeiconsIcon icon={Archive02Icon} strokeWidth={1.5} />Archive</Item>
        </>
      )}
    </>
  );
}

/** Right-click (or the Menu key) on a row or card. */
export function AssessmentMenu({ row, actions, children }: Props & { children: ReactElement }) {
  return <RowContextMenu items={controls => <Items row={row} actions={actions} {...controls} />}>{children}</RowContextMenu>;
}

/** The same actions from a row's Actions button. */
export function AssessmentActions({ row, actions }: Props) {
  return <RowActionsMenu label={`Actions for ${row.item.title}`} items={controls => <Items row={row} actions={actions} {...controls} />} />;
}
