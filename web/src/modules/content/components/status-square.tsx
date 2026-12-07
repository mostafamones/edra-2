import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { STATE_LABELS, type ContentLesson } from "../types";

const TONES: Record<ContentLesson["state"], string> = {
  draft: "bg-muted-foreground/50",
  review: "bg-amber-500",
  published: "bg-emerald-500",
  archived: "border border-muted-foreground/60 bg-transparent",
};

/** A lesson's state as a small colored square; its name and any pending review or unpublished changes are in the tooltip and accessible name. */
export function LessonStatusSquare({ lesson, className }: { lesson: Pick<ContentLesson, "state" | "version" | "published_version" | "review_requested_at">; className?: string }) {
  const notes = [STATE_LABELS[lesson.state],
    lesson.review_requested_at && lesson.state !== "review" && "In review",
    lesson.state === "published" && lesson.version !== lesson.published_version && "Unpublished changes"].filter(Boolean).join(" · ");
  return (
    <Tooltip delayDuration={500}>
      <TooltipTrigger asChild>
        <span role="img" aria-label={notes} className={cn("inline-block size-2.5 shrink-0 rounded-[3px]", TONES[lesson.state], className)} />
      </TooltipTrigger>
      <TooltipContent>{notes}</TooltipContent>
    </Tooltip>
  );
}
