import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SIDE_PANEL_ID = "side-panel";
const subscribe = () => () => {};

/** Where a page's side panel docks: place it after the page's main, inside a flex row. Only the latest panel shows. */
export function SidePanelSlot() {
  return <div id={SIDE_PANEL_ID} className="contents [&>*:not(:last-child)]:hidden" />;
}

/** A titled panel docked beside the page, shifting the page instead of covering it. Full screen on phones. */
export function SidePanel({ title, onClose, className, children }: { title: string; onClose: () => void; className?: string; children: ReactNode }) {
  const target = useSyncExternalStore(subscribe, () => document.getElementById(SIDE_PANEL_ID), () => null);
  if (!target) return null;
  return createPortal(
    <aside aria-label={title} className={cn("shrink-0 border-l bg-background max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:top-(--header-height,4rem) max-md:z-30 md:w-[28rem] xl:w-[32rem]", className)}>
      <div className="sticky top-(--header-height,4rem) flex h-[calc(100svh-var(--header-height,4rem))] flex-col gap-(--page-section-gap) overflow-y-auto px-6 py-(--page-padding-y)">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">{title}</h2>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Close ${title}`} onClick={onClose}>
            <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" />
          </Button>
        </div>
        {children}
      </div>
    </aside>,
    target,
  );
}
