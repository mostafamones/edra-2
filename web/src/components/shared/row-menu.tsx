import { useRef, type ReactElement, type ReactNode, type RefObject } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { MoreHorizontalIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuCheckboxItem, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * What a row's item list receives: the menu it renders in, the element that opened it, and a flag an item sets when it
 * opens something that takes focus (a sheet, a dialog, a field), so the menu doesn't pull focus back to its trigger.
 */
export type RowMenuControls = { menu: "context" | "dropdown"; openerRef: RefObject<HTMLElement | null>; openingRef: RefObject<boolean> };

/** The item parts for whichever menu is rendering, so one item list serves both. */
export function rowMenuParts(menu: RowMenuControls["menu"]) {
  return menu === "context"
    ? { Item: ContextMenuItem, Separator: ContextMenuSeparator, CheckboxItem: ContextMenuCheckboxItem }
    : { Item: DropdownMenuItem as typeof ContextMenuItem, Separator: DropdownMenuSeparator as typeof ContextMenuSeparator, CheckboxItem: DropdownMenuCheckboxItem as typeof ContextMenuCheckboxItem };
}

/** Return focus to the trigger on close unless an item opened something that took it. */
function keepFocus(event: Event, opening: RefObject<boolean>) {
  if (opening.current) { event.preventDefault(); opening.current = false; }
}

function Items({ render, ...controls }: RowMenuControls & { render: (controls: RowMenuControls) => ReactNode }) {
  return render(controls);
}

/** Right-click, the Menu key or Shift+F10 on a focusable row or card. */
export function RowContextMenu({ children, className, items }: { children: ReactElement; className?: string; items: (controls: RowMenuControls) => ReactNode }) {
  const opening = useRef(false);
  const trigger = useRef<HTMLSpanElement>(null);
  return (
    <ContextMenu>
      <ContextMenuTrigger ref={trigger} asChild tabIndex={0} onKeyDown={(event) => {
        if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
        event.preventDefault();
        const rect = event.currentTarget.getBoundingClientRect();
        event.currentTarget.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: rect.left + 16, clientY: rect.top + 16 }));
      }}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className={className} onCloseAutoFocus={(event) => keepFocus(event, opening)}>
        <Items render={items} menu="context" openerRef={trigger} openingRef={opening} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The same items from a row's Actions button. */
export function RowActionsMenu({ label, className, items }: { label: string; className?: string; items: (controls: RowMenuControls) => ReactNode }) {
  const opening = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <DropdownMenu>
      <Tooltip delayDuration={500}>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button ref={trigger} variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground data-[state=open]:text-foreground" aria-label={label}>
              <HugeiconsIcon icon={MoreHorizontalIcon} strokeWidth={1.5} />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Actions</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className={className} onCloseAutoFocus={(event) => keepFocus(event, opening)}>
        <Items render={items} menu="dropdown" openerRef={trigger} openingRef={opening} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
