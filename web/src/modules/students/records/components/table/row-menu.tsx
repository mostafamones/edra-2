import { useNewNote } from "@/modules/notes";
import type { ReactElement } from "react";
import { RowActionsMenu, RowContextMenu, rowMenuParts, type RowMenuControls } from "@/components/shared/row-menu";
import { HugeiconsIcon } from "@hugeicons/react";
import { NoteAddIcon, Archive02Icon, BookOpen01Icon, DashboardSquare01Icon, IdentityCardIcon, LinkSquare02Icon, PencilEdit02Icon, RestoreBinIcon, Task01Icon, UserBlock01Icon, UserCheck01Icon, UserIdVerificationIcon, ViewIcon } from "@hugeicons/core-free-icons";

import Link from "@/components/shared/link";
import { LabelsSubmenu } from "@/modules/labels";
import type { StudentRecordRow } from "../../types";
import type { StudentSheetTab } from "../student-sheet";

/** What a row's menus can do. */
export type RowActions = {
  academyId: string;
  /** Owners and admins get the archive/restore actions. */
  canManage: boolean;
  onApplyLabel: (row: StudentRecordRow, labelId: string, applied: boolean) => void;
  /** Opens the label editor beside `opener`; set only for label managers. */
  onManageLabels?: (opener: HTMLElement | null) => void;
  onOpen: (row: StudentRecordRow) => void;
  /** Opens the student sheet on `tab`. */
  onSheet: (row: StudentRecordRow, tab: StudentSheetTab) => void;
  /** The student's record page. */
  recordHref: (row: StudentRecordRow) => string;
  onArchive: (row: StudentRecordRow, archive: boolean) => void;
  /** Opens the suspension confirmation; managers only, including archived and closed-year records. */
  onSuspension: (row: StudentRecordRow, suspend: boolean) => void;
  /** Opens the student code dialog; omitted while student codes are off. */
  onCode?: (row: StudentRecordRow) => void;
  /** Developer mode student entry for generated linked students; undefined otherwise. */
  viewAsStudent?: (row: StudentRecordRow) => (() => void) | undefined;
};

type Props = { row: StudentRecordRow; actions: RowActions };

/** The one set of actions in both menus. */
function Items({ row, actions, menu, openerRef, openingRef }: Props & RowMenuControls) {
  const newNote = useNewNote();
  const { onManageLabels, onCode } = actions;
  const { Item, Separator } = rowMenuParts(menu);
  const archived = Boolean(row.archivedAt);
  const view = archived ? undefined : actions.viewAsStudent?.(row);
  return (
    <>
      <Item onSelect={() => actions.onSheet(row, "overview")}><HugeiconsIcon icon={DashboardSquare01Icon} strokeWidth={1.5} />Overview</Item>
      <Item onSelect={() => actions.onSheet(row, "assessments")}><HugeiconsIcon icon={Task01Icon} strokeWidth={1.5} />Assessments</Item>
      <Item onSelect={() => actions.onSheet(row, "progress")}><HugeiconsIcon icon={BookOpen01Icon} strokeWidth={1.5} />Progress</Item>
      <Item asChild><Link href={actions.recordHref(row)}><HugeiconsIcon icon={LinkSquare02Icon} strokeWidth={1.5} />Open record</Link></Item>
      <Separator />
      <Item onSelect={() => actions.onOpen(row)}>
        {archived
          ? <><HugeiconsIcon icon={ViewIcon} strokeWidth={1.5} />View</>
          : <><HugeiconsIcon icon={PencilEdit02Icon} strokeWidth={1.5} />Edit</>}
      </Item>
      {newNote && !archived && <Item onSelect={() => newNote({ studentId: row.id })}><HugeiconsIcon icon={NoteAddIcon} strokeWidth={1.5} />New note</Item>}
      {onCode && !archived && <Item onSelect={() => onCode(row)}><HugeiconsIcon icon={IdentityCardIcon} strokeWidth={1.5} />Student code</Item>}
      {view && <Item onSelect={view}><HugeiconsIcon icon={UserIdVerificationIcon} strokeWidth={1.5} />View as student</Item>}
      {/* Labels are organizational metadata: available on archived records too. */}
      <LabelsSubmenu menu={menu} academyId={actions.academyId} domain="students" applied={row.labelIds}
        onApply={(labelId, applied) => actions.onApplyLabel(row, labelId, applied)}
        onManage={onManageLabels && (() => {
          openingRef.current = true;
          const opener = openerRef.current;
          // Open after the menu has closed, so its dismissal cannot close the editor.
          requestAnimationFrame(() => onManageLabels(opener));
        })} />
      {actions.canManage && (
        <>
          <Separator />
          {row.manuallySuspended
            ? <Item onSelect={() => actions.onSuspension(row, false)}><HugeiconsIcon icon={UserCheck01Icon} strokeWidth={1.5} />Restore access</Item>
            : <Item onSelect={() => actions.onSuspension(row, true)}><HugeiconsIcon icon={UserBlock01Icon} strokeWidth={1.5} />Suspend access</Item>}
          {archived
            ? <Item onSelect={() => actions.onArchive(row, false)}><HugeiconsIcon icon={RestoreBinIcon} strokeWidth={1.5} />Restore</Item>
            : <Item variant="destructive" onSelect={() => actions.onArchive(row, true)}><HugeiconsIcon icon={Archive02Icon} strokeWidth={1.5} />Archive</Item>}
        </>
      )}
    </>
  );
}

/** Right-click (or the Menu key) on a row. */
export function StudentRowMenu({ row, actions, children }: Props & { children: ReactElement }) {
  return <RowContextMenu className="w-52" items={controls => <Items row={row} actions={actions} {...controls} />}>{children}</RowContextMenu>;
}

/** The same actions from a row's Actions button. */
export function StudentRowActions({ row, actions }: Props) {
  return <RowActionsMenu label={`Actions for ${row.fullName}`} className="w-52" items={controls => <Items row={row} actions={actions} {...controls} />} />;
}
