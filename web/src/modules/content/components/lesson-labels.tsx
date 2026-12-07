import { cn } from "@/lib/utils";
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
import { setLessonLabel } from "../labels";

const withLabel = (labelIds: string[], labelId: string, on: boolean) => [...labelIds.filter(id => id !== labelId), ...(on ? [labelId] : [])];

/** A lesson's labels as the student card shows them: an outline button with the count, listing the labels in its tooltip and changing them from its menu. `expanded` shows every label beside a ghost Labels button instead. */
export function LessonLabels({ academyId, lessonId, labelIds, expanded }: { academyId: string; lessonId: string; labelIds: string[]; expanded?: boolean }) {
  const cache = useQueryClient();
  const applied = useLabels(academyId, "content").data?.filter(label => labelIds.includes(label.id)) ?? [];
  // Labels being written: one label never has two writes racing each other.
  const sending = useRef(new Set<string>());
  const lessonKey = ["content", academyId, "lesson", lessonId], workspaceKey = ["content", academyId, "workspace"];
  /** Shows the label on the cached lesson and library before the server answers. */
  const show = (labelId: string, on: boolean) => {
    cache.setQueryData<ContentDetail>(lessonKey, detail => detail && { ...detail, labelIds: withLabel(detail.labelIds, labelId, on) });
    cache.setQueryData<ContentWorkspace>(workspaceKey, current => current && { ...current, labelIds: { ...current.labelIds, [lessonId]: withLabel(current.labelIds[lessonId] ?? [], labelId, on) } });
  };
  async function apply(labelId: string, on: boolean) {
    if (sending.current.has(labelId)) return;
    sending.current.add(labelId);
    let message: string | null = null;
    try {
      // A request already running would otherwise overwrite the change when it finishes.
      await Promise.all([cache.cancelQueries({ queryKey: lessonKey, exact: true }), cache.cancelQueries({ queryKey: workspaceKey, exact: true })]);
      show(labelId, on);
      const result = await setLessonLabel({ academyId, lessonId, labelId, applied: on });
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
  const trigger = <DropdownMenuTrigger asChild>
    <Button variant={expanded ? "ghost" : "outline"} size={counted || expanded ? "xs" : "icon-xs"} className={cn("shrink-0 tabular-nums", expanded && "text-muted-foreground/60")} aria-label={applied.length ? `Labels: ${applied.map(label => label.name).join(", ")}` : "Labels"}>
      <HugeiconsIcon icon={LabelIcon} strokeWidth={1.5} aria-hidden="true" />
      {counted && labelIds.length}{expanded && "Labels"}
    </Button>
  </DropdownMenuTrigger>;
  return <>{expanded && <LabelBadges labels={applied} className="contents" />}<DropdownMenu>
    {/* The expanded button names itself, so it needs no tooltip. */}
    {expanded ? trigger : <Tooltip delayDuration={500}>
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      {applied.length ? (
        // The popover surface, as in LabelOverflow, so the badges keep their colors.
        <TooltipContent className="max-w-none bg-popover px-1.5 text-popover-foreground shadow-md ring-1 ring-foreground/10 [&_svg]:bg-popover [&_svg]:fill-popover">
          <LabelBadges labels={applied} className="flex-col flex-nowrap items-start" />
        </TooltipContent>
      ) : <TooltipContent>Labels</TooltipContent>}
    </Tooltip>}
    <DropdownMenuContent align="start" className="max-h-80 max-w-64 min-w-44 overflow-y-auto">
      <LabelsMenuItems menu="dropdown" academyId={academyId} domain="content" applied={labelIds} onApply={(labelId, on) => void apply(labelId, on)} />
    </DropdownMenuContent>
  </DropdownMenu></>;
}
