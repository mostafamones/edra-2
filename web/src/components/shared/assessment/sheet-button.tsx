import { SidebarRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useOpenSheet } from "@/components/shared/sheet-stack";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function AssessmentSheetButton({ type, id }: { type: "assignment" | "exam"; id: string }) {
  const open = useOpenSheet();
  if (!open) return null;
  return (
    <Tooltip delayDuration={350}>
      <TooltipTrigger asChild>
        <Button type="button" variant="outline" size="icon" aria-label="Open assessment sheet"
          onClick={event => open({ kind: "assessment", type, id, tab: "summary" }, event.currentTarget)}>
          <HugeiconsIcon icon={SidebarRight01Icon} strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Open assessment sheet</TooltipContent>
    </Tooltip>
  );
}
