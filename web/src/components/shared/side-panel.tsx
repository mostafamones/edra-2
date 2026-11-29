import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { OverlayPanel } from "@/components/ui/overlay-panel";
import { cn } from "@/lib/utils";

/** A titled panel on the right edge of the page. Render it inside a `relative` page wrapper. */
export function SidePanel({ title, onClose, className, children }: { title: string; onClose: () => void; className?: string; children: ReactNode }) {
  return (
    <OverlayPanel aria-label={title} className={cn("w-[32rem] max-w-full", className)}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">{title}</h2>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Close ${title}`} onClick={onClose}>
          <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </div>
      {children}
    </OverlayPanel>
  );
}
