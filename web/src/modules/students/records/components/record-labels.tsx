import { useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { LabelIcon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AcademyEntry } from "@/modules/academies";
import { canManageLabels, LabelManager, LabelOverflow, LabelsMenuItems, useLabels } from "@/modules/labels";
import { useStudentLabels } from "../use-labels";

/** `iconOnly` shrinks the control to its icon, for a record with no labels sitting beside other badges. */
type Props = { academy: AcademyEntry; recordId: string; labelIds: string[]; iconOnly?: boolean };

/** A student page's labels for its annual record, with the control that changes them. Works on archived and closed-year records too. */
export function StudentRecordLabels({ academy, recordId, labelIds, iconOnly = false }: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [managing, setManaging] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const catalog = useLabels(academy.id, "students");
  const { applyToRecord, definitionChanges } = useStudentLabels(academy.id);
  const manager = canManageLabels(academy.role);
  const menu = (
    <DropdownMenu>
      {iconOnly ? (
        <Tooltip delayDuration={500}>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button ref={trigger} variant="ghost" size="icon-xs" className="shrink-0 text-muted-foreground" aria-label="Labels">
                <HugeiconsIcon icon={LabelIcon} strokeWidth={1.5} aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>Labels</TooltipContent>
        </Tooltip>
      ) : (
        <DropdownMenuTrigger asChild>
          <Button ref={trigger} variant="ghost" size="xs" className="h-5 shrink-0 rounded-sm px-1.5 text-muted-foreground">
            <HugeiconsIcon icon={LabelIcon} strokeWidth={1.5} aria-hidden="true" />Labels
          </Button>
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent align="start" className="max-h-80 max-w-64 min-w-44 overflow-y-auto">
        <LabelsMenuItems menu="dropdown" academyId={academy.id} domain="students" applied={labelIds}
          onApply={(labelId, applied) => void applyToRecord(recordId, labelId, applied)}
          // Open after the menu has closed, so its dismissal cannot close the editor.
          onManage={manager ? () => requestAnimationFrame(() => { setOpener(trigger.current); setManaging(true); }) : undefined} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1.5">
      {catalog.isPending && labelIds.length > 0 ? (
        <>
          <Skeleton className="h-5 w-16" />
          {menu}
        </>
      ) : <LabelOverflow labels={catalog.data?.filter((label) => labelIds.includes(label.id)) ?? []} trailing={menu} />}
      {manager && <LabelManager hideTrigger academyId={academy.id} domain="students" open={managing} opener={opener} onOpenChange={setManaging} {...definitionChanges} />}
    </div>
  );
}
