import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { Label } from "../types";
import { LabelBadge, LabelBadges } from "./badge";

/** A card's labels on one line; when they don't fit, the first stays whole and the rest collapse into a +N with their badges in a tooltip. */
export function LabelOverflow({ labels, className, trailing }: { labels: readonly Label[]; className?: string; trailing?: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const full = useRef<HTMLDivElement>(null);
  const tail = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  // Labels can arrive after the first render, and nothing is mounted to measure until they do.
  const hasLabels = labels.length > 0;

  // Measured before paint, so a row that doesn't fit never shows every badge first.
  useLayoutEffect(() => {
    if (!root.current || !full.current) return;
    const [available, needed] = [root.current, full.current];
    // A trailing control sits right after the badges, so it shares their width (plus the 4px gap).
    const measure = () => setOverflowing(needed.offsetWidth + (tail.current ? tail.current.offsetWidth + 4 : 0) > available.clientWidth);
    measure();
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; measure(); });
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(available);
    observer.observe(needed);
    if (tail.current) observer.observe(tail.current);
    return () => { observer.disconnect(); if (frame) cancelAnimationFrame(frame); };
  }, [hasLabels]);

  if (!hasLabels && !trailing) return null;
  const [first, ...rest] = labels;
  return (
    <div ref={root} className={cn("relative min-w-0 flex-1 basis-0", className)}>
      {/* The whole row at full width, kept out of layout, so the badges can return when it fits again. */}
      <div aria-hidden="true" className="invisible absolute h-0 w-0 overflow-hidden">
        <div ref={full} className="flex w-max gap-1">{labels.map((label) => <LabelBadge key={label.id} label={label} />)}</div>
      </div>
      <div className="flex items-center gap-1">
      {!hasLabels ? null : overflowing && rest.length > 0 ? (
        <>
          <div className="flex min-w-0"><LabelBadge label={first} /></div>
          <Tooltip delayDuration={500}>
            {/* Above the stretched link so it can be hovered. */}
            <TooltipTrigger asChild>
              <Badge variant="secondary" tabIndex={0} className="relative z-10 cursor-default font-normal">
                <span aria-hidden="true">+{rest.length}</span>
                <span className="sr-only">{rest.map((label) => label.name).join(", ")}</span>
              </Badge>
            </TooltipTrigger>
            {/* The popover surface, not the inverted tooltip one, so the badges keep the colors they have on the card. */}
            <TooltipContent className="max-w-none bg-popover px-1.5 text-popover-foreground shadow-md ring-1 ring-foreground/10 [&_svg]:bg-popover [&_svg]:fill-popover">
              <LabelBadges labels={rest} className="flex-col flex-nowrap items-start" />
            </TooltipContent>
          </Tooltip>
        </>
      ) : (
        <LabelBadges labels={labels} className="flex-nowrap" />
      )}
      {trailing && <div ref={tail} className="shrink-0">{trailing}</div>}
      </div>
    </div>
  );
}
