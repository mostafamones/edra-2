import type { ReactNode } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";

export function RecordFact({ icon, label, children }: { icon: IconSvgElement; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
        <HugeiconsIcon icon={icon} size={18} strokeWidth={1.5} aria-hidden="true" />
      </span>
      <dl className="min-w-0 flex-1 space-y-0.5">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="min-w-0 break-words text-sm font-medium">{children}</dd>
      </dl>
    </div>
  );
}
