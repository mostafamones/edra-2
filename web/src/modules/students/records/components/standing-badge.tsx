import { HugeiconsIcon } from "@hugeicons/react";
import { ChevronDownIcon, ChevronsDownIcon, ChevronsUpIcon, ChevronUpIcon } from "@hugeicons/core-free-icons";
import { cn } from "cn";

import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { paletteChip } from "@/lib/palette";
import {
  STANDING_PALETTE, standingLabel, standingSummary, standingTooltip, type StandingTrend, type StudentStanding,
} from "../standing";

const TREND_TOOLTIP_DELAY_MS = 500;

const TREND_ICON: Record<Exclude<StandingTrend, "steady">, typeof ChevronUpIcon> = {
  up: ChevronUpIcon,
  up_fast: ChevronsUpIcon,
  down: ChevronDownIcon,
  down_fast: ChevronsDownIcon,
};

function TrendArrow({ trend }: { trend: StandingTrend }) {
  if (trend === "steady") return null;
  return (
    <HugeiconsIcon
      icon={TREND_ICON[trend]}
      strokeWidth={1.5}
      data-icon="inline-end"
      aria-hidden="true"
    />
  );
}

/** Student academic standing badge with directional and fast-change chevrons inside the badge. */
export function StandingBadge({ standing, className }: { standing: StudentStanding; className?: string }) {
  const summary = standingSummary(standing);
  const details = standingTooltip(standing);

  return (
    <TooltipProvider delayDuration={TREND_TOOLTIP_DELAY_MS} skipDelayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          {standing.tier === null ? (
            <Badge
              variant="secondary"
              role="img"
              aria-label={summary}
              tabIndex={0}
              className={cn("font-medium outline-none", className)}
            >
              In progress
            </Badge>
          ) : (
            <Badge
              variant="outline"
              role="img"
              aria-label={summary}
              tabIndex={0}
              className={cn(
                "border-transparent font-medium outline-none",
                paletteChip(STANDING_PALETTE[standing.tier]),
                className,
              )}
            >
              {standingLabel(standing.tier)}
              <TrendArrow trend={standing.trend} />
            </Badge>
          )}
        </TooltipTrigger>
        <TooltipContent>{details}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
