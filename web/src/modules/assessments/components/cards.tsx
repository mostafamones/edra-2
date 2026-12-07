import Link from "@/components/shared/link";
import { HugeiconsIcon } from "@hugeicons/react";

import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { itemKey, TYPE_LABELS } from "../types";
import { AssessmentDate, AssessmentStatus, AudienceLine, MarkedCount, PartsSummary, TYPE_ICONS } from "./facts";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { GroupToggle, type RowGroup } from "./groups";
import { LabelOverflow } from "@/modules/labels";
import { AssessmentActions, AssessmentMenu, type RowActions } from "./menu";

/** Card view of the same rows, in the same order, as the table. Each card opens its workspace. */
type Props = { groups: RowGroup[]; collapsed: ReadonlySet<string>; onToggle: (key: string) => void; actions: RowActions };

export function AssessmentCards({ groups, collapsed, onToggle, actions }: Props) {
  if (!groups[0]?.type) return <Cards rows={groups[0]?.rows ?? []} actions={actions} />;
  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => {
        const open = !collapsed.has(group.key);
        return (
          <Collapsible key={group.key} open={open} onOpenChange={() => onToggle(group.key)} className="flex flex-col gap-2">
            <h2><CollapsibleTrigger asChild><GroupToggle group={group} open={open} /></CollapsibleTrigger></h2>
            <CollapsibleContent><Cards rows={group.rows} actions={actions} /></CollapsibleContent>
          </Collapsible>
        );
      })}
    </div>
  );
}

function Cards({ rows, actions }: { rows: RowGroup["rows"]; actions: RowActions }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 *:duration-300 *:ease-out *:animate-in *:fade-in *:slide-in-from-bottom-2 *:fill-mode-backwards motion-reduce:*:animate-none">
      {rows.map((row, index) => {
        const { item, href, audience } = row;
        return (
        <AssessmentMenu key={itemKey(item)} row={row} actions={actions}>
          <li style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }} className="min-w-0 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            {/* Same stretched-link pattern as the existing assessment cards: the whole card is one target. */}
            <Card size="sm" className="relative h-full gap-0 rounded-lg py-0 ring-0 transition-colors focus-within:ring-3 focus-within:ring-ring/50 hover:bg-muted/30">
              <div className="flex items-start gap-3 p-4">
                <Tooltip delayDuration={500}>
                  {/* Above the stretched link so it can be hovered. */}
                  <TooltipTrigger asChild>
                    <span className="relative z-10 flex size-10 shrink-0 cursor-default items-center justify-center rounded-lg bg-muted text-foreground">
                      <HugeiconsIcon icon={TYPE_ICONS[item.type]} strokeWidth={1.5} className="size-5" aria-hidden="true" />
                      <span className="sr-only">{TYPE_LABELS[item.type]}</span>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{TYPE_LABELS[item.type]}</TooltipContent>
                </Tooltip>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <Link href={href} crumb={item.title} className="block truncate font-medium text-foreground outline-none after:absolute after:inset-0 after:rounded-lg">{item.title}</Link>
                  <AudienceLine audience={item.audience} name={audience} />
                </div>
                {/* Above the stretched link so it can be clicked. */}
                <div className="relative z-10 -mt-1 -mr-1"><AssessmentActions row={row} actions={actions} /></div>
              </div>
              {/* Status keeps this line present, so adding the first label doesn't resize the row. */}
              <div className="mb-3 flex items-start gap-2 px-4">
                <div className="shrink-0"><AssessmentStatus item={item} /></div>
                {item.labels.length > 0 && <Separator orientation="vertical" className="mt-1 h-3 data-vertical:self-auto" />}
                <LabelOverflow labels={item.labels} />
              </div>
              <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/70 px-4 py-2.5 text-xs text-muted-foreground">
                <PartsSummary item={item} />
                <span><MarkedCount item={item} /><span className="sr-only"> marked</span></span>
                <div className="ml-auto min-w-0"><AssessmentDate item={item} /></div>
              </div>
            </Card>
          </li>
        </AssessmentMenu>
        );
      })}
    </ul>
  );
}
