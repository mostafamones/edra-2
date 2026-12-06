import { useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { LabelIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { LabelBadges, LabelsMenuItems, labelsQueryKey, useLabels } from "@/modules/labels";
import type { ContentDetail, ContentWorkspace } from "../data";
import { setUnitLabel } from "../labels";

const withLabel = (labelIds: string[], labelId: string, on: boolean) => [...labelIds.filter(id => id !== labelId), ...(on ? [labelId] : [])];

/** A unit's labels as the student card shows them: an outline button with the count, listing the labels in its tooltip and changing them from its menu. `expanded` shows every label beside an icon-only button instead. */
export function UnitLabels({ academyId, unitId, labelIds, expanded }: { academyId: string; unitId: string; labelIds: string[]; expanded?: boolean }) {
  const cache = useQueryClient();
  const applied = useLabels(academyId, "content").data?.filter(label => labelIds.includes(label.id)) ?? [];
  // Labels being written: one label never has two writes racing each other.
  const sending = useRef(new Set<string>());
  const unitKey = ["content", academyId, "unit", unitId], workspaceKey = ["content", academyId, "workspace"];
  /** Shows the label on the cached unit and library before the server answers. */
  const show = (labelId: string, on: boolean) => {
    cache.setQueryData<ContentDetail>(unitKey, detail => detail && { ...detail, labelIds: withLabel(detail.labelIds, labelId, on) });
    cache.setQueryData<ContentWorkspace>(workspaceKey, current => current && { ...current, labelIds: { ...current.labelIds, [unitId]: withLabel(current.labelIds[unitId] ?? [], labelId, on) } });
  };
  async function apply(labelId: string, on: boolean) {
    if (sending.current.has(labelId)) return;
    sending.current.add(labelId);
    let message: string | null = null;
    try {
      // A request already running would otherwise overwrite the change when it finishes.
      await Promise.all([cache.cancelQueries({ queryKey: unitKey, exact: true }), cache.cancelQueries({ queryKey: workspaceKey, exact: true })]);
      show(labelId, on);
      const result = await setUnitLabel({ academyId, unitId, labelId, applied: on });
      if (!result.ok) {
        message = result.message;
        if (result.code === "label_not_found") void cache.invalidateQueries({ queryKey: labelsQueryKey(academyId, "content") });
      }
    } catch { message = "Could not reach the server. Check your connection and try again."; }
    finally {
      sending.current.delete(labelId);
      if (message) { show(labelId, !on); toast.error(message); }
      // Refreshing between quick changes would bring back the state before the later ones.
      if (sending.current.size === 0) void cache.invalidateQueries({ queryKey: ["content", academyId] });
    }
  }
  const counted = !expanded && labelIds.length > 0;
  return <>{expanded && <LabelBadges labels={applied} className="contents" />}<DropdownMenu>
    <Tooltip delayDuration={500}>
      <TooltipTrigger asChild>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size={counted ? "xs" : "icon-xs"} className="shrink-0 tabular-nums" aria-label={applied.length ? `Labels: ${applied.map(label => label.name).join(", ")}` : "Labels"}>
            <HugeiconsIcon icon={LabelIcon} strokeWidth={1.5} aria-hidden="true" />
            {counted && labelIds.length}
          </Button>
        </DropdownMenuTrigger>
      </TooltipTrigger>
      {applied.length && !expanded ? (
        // The popover surface, as in LabelOverflow, so the badges keep their colors.
        <TooltipContent className="max-w-none bg-popover px-1.5 text-popover-foreground shadow-md ring-1 ring-foreground/10 [&_svg]:bg-popover [&_svg]:fill-popover">
          <LabelBadges labels={applied} className="flex-col flex-nowrap items-start" />
        </TooltipContent>
      ) : <TooltipContent>Labels</TooltipContent>}
    </Tooltip>
    <DropdownMenuContent align="start" className="max-h-80 max-w-64 min-w-44 overflow-y-auto">
      <LabelsMenuItems menu="dropdown" academyId={academyId} domain="content" applied={labelIds} onApply={(labelId, on) => void apply(labelId, on)} />
    </DropdownMenuContent>
  </DropdownMenu></>;
}
