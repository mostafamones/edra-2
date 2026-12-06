import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { STATE_LABELS, type ContentUnit } from "../types";

const TONES: Record<ContentUnit["state"], string> = {
  draft: "bg-muted-foreground/50",
  review: "bg-amber-500",
  published: "bg-emerald-500",
  archived: "border border-muted-foreground/60 bg-transparent",
};

/** A unit's state as a small colored square; its name and any pending review or unpublished changes are in the tooltip and accessible name. */
export function UnitStatusSquare({ unit, className }: { unit: Pick<ContentUnit, "state" | "version" | "published_version" | "review_requested_at">; className?: string }) {
  const notes = [STATE_LABELS[unit.state],
    unit.review_requested_at && unit.state !== "review" && "In review",
    unit.state === "published" && unit.version !== unit.published_version && "Unpublished changes"].filter(Boolean).join(" · ");
  return (
    <Tooltip delayDuration={500}>
      <TooltipTrigger asChild>
        <span role="img" aria-label={notes} className={cn("inline-block size-2.5 shrink-0 rounded-[3px]", TONES[unit.state], className)} />
      </TooltipTrigger>
      <TooltipContent>{notes}</TooltipContent>
    </Tooltip>
  );
}
