import { useId, useRef } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** A titled row of cards that scrolls sideways, snapping to each card, with a View all action. */
export function Rail({ title, viewAll, children }: { title: string; viewAll: React.ReactNode; children: React.ReactNode }) {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const scroll = (direction: 1 | -1) => {
    const element = list.current;
    if (!element) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    element.scrollBy({ left: direction * element.clientWidth * 0.8, behavior: reduced ? "auto" : "smooth" });
  };
  return (
    <section aria-labelledby={id} className="min-w-0 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id={id} dir="auto" className="min-w-0 truncate font-heading text-base font-semibold tracking-tight">{title}</h2>
        <div className="flex shrink-0 items-center gap-1">
          {([[-1, ArrowLeft01Icon, "Scroll back"], [1, ArrowRight01Icon, "Scroll forward"]] as const).map(([direction, icon, label]) => (
            <Tooltip key={label} delayDuration={400}>
              <TooltipTrigger asChild>
                <Button size="icon-sm" variant="ghost" className="hidden text-muted-foreground sm:inline-flex" aria-label={label} onClick={() => scroll(direction)}>
                  <HugeiconsIcon icon={icon} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{label}</TooltipContent>
            </Tooltip>
          ))}
          {viewAll}
        </div>
      </div>
      <ul ref={list} className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 [scrollbar-width:thin] *:w-64 *:shrink-0 *:snap-start sm:*:w-72">
        {children}
      </ul>
    </section>
  );
}
