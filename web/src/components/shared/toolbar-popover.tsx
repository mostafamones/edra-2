import { useRef, useState, type ReactNode } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";

import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** `name` is the button's accessible name when it differs from `label`; `mark` sits on the button's corner; `autoFocus` selects what opening focuses. */
export type ToolbarPanel = { key: string; label: string; icon: IconSvgElement; name?: string; mark?: ReactNode; autoFocus?: string; content: ReactNode };

/** Icon buttons in one group sharing one popover: clicking another button keeps it open and slides its panel in from that side. `children` join the group. */
export function ToolbarPopover({ panels, children }: { panels: ToolbarPanel[]; children?: ReactNode }) {
  // `index` outlives `open` so the panel stays rendered through the closing animation.
  const [view, setView] = useState({ open: false, index: 0, slide: 0 });
  const anchor = useRef<HTMLDivElement>(null), opener = useRef<HTMLElement | null>(null);
  const shown = panels[view.index];
  function select(index: number, button: HTMLElement) {
    opener.current = button;
    setView(current => current.open && current.index === index ? { ...current, open: false } : { open: true, index, slide: current.open ? index - current.index : 0 });
  }
  return <Popover open={view.open && !!shown} onOpenChange={open => setView(current => ({ ...current, open }))}>
    <PopoverAnchor asChild>
      <ButtonGroup ref={anchor}>
        {panels.map((panel, index) => <Tooltip key={panel.key}>
          <TooltipTrigger asChild>
            <Button variant="outline" size="icon" className="relative aria-expanded:bg-muted" aria-label={panel.name ?? panel.label} aria-haspopup="dialog" aria-expanded={view.open && view.index === index}
              onClick={event => select(index, event.currentTarget)}>
              <HugeiconsIcon icon={panel.icon} strokeWidth={1.5} aria-hidden="true" />{panel.mark}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{panel.label}</TooltipContent>
        </Tooltip>)}
        {children}
      </ButtonGroup>
    </PopoverAnchor>
    <PopoverContent align="end" aria-label={shown?.label} className="w-72 max-w-[calc(100vw-2rem)] overflow-hidden p-0"
      onOpenAutoFocus={event => {
        const target = shown?.autoFocus && (event.currentTarget as HTMLElement).querySelector<HTMLElement>(shown.autoFocus);
        if (target) { event.preventDefault(); target.focus(); }
      }}
      // There is no trigger for Radix to return focus to; the button that opened it gets it back.
      onCloseAutoFocus={event => { event.preventDefault(); opener.current?.focus({ preventScroll: true }); }}
      // The other buttons switch the panel; without this their press would dismiss the popover first.
      onInteractOutside={event => { if (anchor.current?.contains(event.target as Node)) event.preventDefault(); }}>
      {shown && <div key={shown.key} className={cn("flex max-h-[min(36rem,var(--radix-popover-content-available-height))] flex-col gap-3 overflow-y-auto p-4 duration-200 motion-reduce:animate-none",
        view.slide > 0 && "animate-in fade-in-0 slide-in-from-right-6", view.slide < 0 && "animate-in fade-in-0 slide-in-from-left-6")}>
        {shown.content}
      </div>}
    </PopoverContent>
  </Popover>;
}
