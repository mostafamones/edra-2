
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { IconAlertTriangle, IconChevronDown, type Icon } from "@/components/shared/icons";

import { RichText } from "../images/text";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Card, CardAction, CardHeader, CardTitle } from "@/components/ui/card";
import { formatScore } from "@/lib/score";

export type PartRow = {
  id: string;
  position: number;
  instructions: string;
  questions: { id: string; position: number; number?: number; prompt: string; maxScore: string; excluded?: boolean }[];
  title: string;
  Icon: Icon;
  /** "Edra questions · 3 questions". */
  detail: string;
  maxScore: string;
  /** What still blocks the part; empty once it is complete. */
  issues: string[];
};

/** The parts as list rows: type, size, marks, and (until setup is finished) what still blocks them. */
export function PartsCard({ parts }: { parts: PartRow[] }) {
  const [expanded, setExpanded] = useState(false);
  const canFold = parts.length > 4 && !parts.some(part => part.issues.length);
  const visible = canFold && !expanded ? parts.slice(0, 4) : parts;
  return (
    <Card className="min-w-0 gap-0 py-0">
      <CardHeader className="py-3">
        <CardTitle>Parts <span className="ml-1 text-xs font-normal text-muted-foreground">{parts.length}</span></CardTitle>
        {canFold && (
          <CardAction>
            <Button size="xs" variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? "Show fewer" : `View all ${parts.length}`}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      {parts.length === 0 ? (
        <Empty><EmptyHeader><EmptyTitle>No parts yet</EmptyTitle></EmptyHeader></Empty>
      ) : (
        <ol className="divide-y border-t">
          {visible.map((part) => <Part key={part.id} part={part} />)}
        </ol>
      )}
    </Card>
  );
}

function Part({ part }: { part: PartRow }) {
  const expandable = part.questions.length > 0 || !!part.instructions.trim();
  const heading = (
    <>
      <part.Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block font-medium wrap-anywhere">{part.title || `Part ${part.position}`}</span>
        <span className="block text-xs text-muted-foreground">{part.detail}</span>
      </span>
      <span className="shrink-0 tabular-nums">{formatScore(part.maxScore)} marks</span>
      {expandable && <IconChevronDown aria-hidden="true" className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />}
    </>
  );
  return (
    <Collapsible asChild>
      <li className="text-sm">
        {expandable ? (
          <CollapsibleTrigger className="group flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50 focus-visible:outline-ring focus-visible:-outline-offset-2">
            {heading}
          </CollapsibleTrigger>
        ) : <div className="flex items-center gap-3 py-3 pr-11 pl-4">{heading}</div>}
        {part.issues.length > 0 && (
          <ul className="space-y-1 px-4 pb-3 text-xs text-destructive">
            {part.issues.map((issue) => (
              <li key={issue} className="flex items-center gap-1.5">
                <IconAlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />{issue}
              </li>
            ))}
          </ul>
        )}
        <CollapsibleContent className="bg-muted/30 px-4">
          {part.instructions && <div className="pt-3 whitespace-pre-wrap text-muted-foreground wrap-anywhere"><RichText value={part.instructions} /></div>}
          <ol className="divide-y">
            {part.questions.map((question) => (
              <li key={question.id} className="flex items-baseline gap-3 py-3">
                <span className="text-xs text-muted-foreground tabular-nums">Q{question.number ?? question.position}</span>
                <div className="min-w-0 flex-1 overflow-x-auto wrap-anywhere">
                  <RichText value={question.prompt || "Untitled question"} images="thumbnails" />
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">{question.excluded ? "Excluded" : `${formatScore(question.maxScore)} marks`}</span>
              </li>
            ))}
          </ol>
        </CollapsibleContent>
      </li>
    </Collapsible>
  );
}
