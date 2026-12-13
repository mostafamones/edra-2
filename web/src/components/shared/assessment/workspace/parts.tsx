
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { IconAlertTriangle, IconArrowRight, type Icon } from "@/components/shared/icons";

import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Card } from "@/components/ui/card";
import { formatScore } from "@/lib/score";

export type PartRow = {
  id: string;
  position: number;
  title: string;
  Icon: Icon;
  /** "Edra questions · 3 questions". */
  detail: string;
  maxScore: string;
  /** What still blocks the part; empty once it is complete. */
  issues: string[];
};

/** The parts as list rows: type, size, marks, and (until setup is finished) what still blocks them. */
export function PartsCard({ parts, onView }: { parts: PartRow[]; onView: (partId: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const canFold = parts.length > 4 && !parts.some(part => part.issues.length);
  const visible = canFold && !expanded ? parts.slice(0, 4) : parts;
  return (
    <Card className="flex h-full min-w-0 flex-col gap-0 overflow-hidden py-0">
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b px-4">
        <h3 className="text-sm font-medium">
          Parts <span className="ml-1 text-xs font-normal text-muted-foreground tabular-nums">{parts.length}</span>
        </h3>
        {canFold && (
          <Button size="xs" variant="ghost" className="-mr-1.5 text-muted-foreground" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Show fewer" : `View all ${parts.length}`}
          </Button>
        )}
      </div>
      {parts.length === 0 ? (
        <Empty className="my-auto border-0 py-6"><EmptyHeader><EmptyTitle className="text-sm">No parts yet</EmptyTitle></EmptyHeader></Empty>
      ) : (
        <ol className="divide-y">
          {visible.map((part) => <Part key={part.id} part={part} onView={onView} />)}
        </ol>
      )}
    </Card>
  );
}

function Part({ part, onView }: { part: PartRow; onView: (partId: string) => void }) {
  return (
    <li className="text-sm">
      <Button variant="ghost" onClick={() => onView(part.id)} className="group h-auto min-h-[4.875rem] w-full justify-start gap-3 rounded-none px-4 py-4 text-left whitespace-normal">
        <part.Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium wrap-anywhere">{part.title || `Part ${part.position}`}</span>
          <span className="block font-normal text-xs text-muted-foreground">{part.detail}</span>
        </span>
        <span className="shrink-0 tabular-nums">{formatScore(part.maxScore)} marks</span>
        <IconArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </Button>
      {part.issues.length > 0 && (
        <ul className="space-y-1 px-4 pb-3 text-xs text-destructive">
          {part.issues.map((issue) => (
            <li key={issue} className="flex items-center gap-1.5">
              <IconAlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />{issue}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
