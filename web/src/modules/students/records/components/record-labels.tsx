import { useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { LabelIcon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AcademyEntry } from "@/modules/academies";
import { canManageLabels, LabelBadges, LabelManager, LabelOverflow, LabelsMenuItems, useLabels } from "@/modules/labels";
import { useStudentLabels } from "../use-labels";

/** `compact` shows only an outline button with the label count, listing the labels in its tooltip, as if the row always overflowed. */
type Props = { academy: AcademyEntry; recordId: string; labelIds: string[]; compact?: boolean };

/** A student page's labels for its annual record, with the control that changes them. Works on archived and closed-year records too. */
export function StudentRecordLabels({ academy, recordId, labelIds, compact = false }: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [managing, setManaging] = useState(false);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const catalog = useLabels(academy.id, "students");
  const { applyToRecord, definitionChanges } = useStudentLabels(academy.id);
  const manager = canManageLabels(academy.role);
  const applied = catalog.data?.filter((label) => labelIds.includes(label.id)) ?? [];
  const menu = (
    <DropdownMenu>
      {compact ? (
        <Tooltip delayDuration={500}>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button ref={trigger} variant="outline" size={labelIds.length ? "xs" : "icon-xs"} className="shrink-0 tabular-nums" aria-label={applied.length ? `Labels: ${applied.map((label) => label.name).join(", ")}` : "Labels"}>
                <HugeiconsIcon icon={LabelIcon} strokeWidth={1.5} aria-hidden="true" />
                {labelIds.length > 0 && labelIds.length}
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          {applied.length ? (
            // The popover surface, as in LabelOverflow, so the badges keep their colors.
            <TooltipContent className="max-w-none bg-popover px-1.5 text-popover-foreground shadow-md ring-1 ring-foreground/10 [&_svg]:bg-popover [&_svg]:fill-popover">
              <LabelBadges labels={applied} className="flex-col flex-nowrap items-start" />
            </TooltipContent>
          ) : <TooltipContent>Labels</TooltipContent>}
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
    <div className={compact ? "flex shrink-0" : "flex min-w-0 flex-1 items-center gap-1.5"}>
      {compact ? menu : catalog.isPending && labelIds.length > 0 ? (
        <>
          <Skeleton className="h-5 w-16" />
          {menu}
        </>
      ) : <LabelOverflow labels={applied} trailing={menu} />}
      {manager && <LabelManager hideTrigger academyId={academy.id} domain="students" open={managing} opener={opener} onOpenChange={setManaging} {...definitionChanges} />}
    </div>
  );
}
