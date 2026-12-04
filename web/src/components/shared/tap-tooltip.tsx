import * as React from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * A tooltip that opens on hover/focus with a mouse and toggles on tap with touch or pen,
 * where Radix tooltips never open. Use it for information-only triggers, not for actions.
 */
export function TapTooltip({ content, children, ...contentProps }: { content: React.ReactNode; children: React.ReactElement } & Omit<React.ComponentProps<typeof TooltipContent>, "content" | "children">) {
  const [open, setOpen] = React.useState(false);
  const touch = React.useRef(false);
  // The tap's pointerdown counts as "outside" the open content and closes it first, so toggle from the state before it.
  const wasOpen = React.useRef(false);
  return (
    <Tooltip open={open} onOpenChange={setOpen} delayDuration={400}>
      <TooltipTrigger
        asChild
        onPointerDown={(event) => {
          touch.current = event.pointerType !== "mouse";
          wasOpen.current = open;
        }}
        onClick={(event) => {
          if (!touch.current) return;
          // Prevent Radix's close-on-click so the tap toggles instead.
          event.preventDefault();
          setOpen(!wasOpen.current);
        }}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent {...contentProps}>{content}</TooltipContent>
    </Tooltip>
  );
}
