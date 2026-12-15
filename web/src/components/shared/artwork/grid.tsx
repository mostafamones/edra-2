import { HugeiconsIcon } from "@hugeicons/react";
import { Tick02Icon, UnavailableIcon } from "@hugeicons/core-free-icons";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Artwork } from "@/lib/artwork";
import { cn } from "@/lib/utils";

import { ArtworkArt } from "./art";

const ITEM = "relative shrink-0 cursor-pointer rounded-lg outline-none transition-[filter] hover:brightness-115 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-checked:ring-2 aria-checked:ring-primary aria-checked:ring-offset-2 aria-checked:ring-offset-background";
const NONE = "";

/**
 * Artwork choices as one radio group, all shown in `color`. Banner items use the banner crop; tiles are square.
 * `none` adds a first choice that clears the artwork. Double-click (or Enter on a chosen item) commits.
 */
export function ArtworkGrid({ items, value, color, variant, none, noneLabel = "None", onSelect, onCommit, className }: {
  items: readonly Artwork[]; value: string | null; color: string | null; variant: "banner" | "tile";
  none?: boolean; noneLabel?: string; onSelect: (id: string | null) => void; onCommit?: () => void; className?: string;
}) {
  return (
    <RadioGroupPrimitive.Root aria-label="Artwork" value={value ?? NONE} loop={false}
      onValueChange={next => onSelect(next === NONE ? null : next)}
      onKeyDown={event => { if (event.key === "Enter" && onCommit) { event.preventDefault(); onCommit(); } }}
      className={cn("grid content-start gap-2 p-1", variant === "banner" ? "grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] auto-rows-16" : "grid-cols-6", className)}>
      {none && (
        <Choice label={noneLabel} value={NONE}>
          <span className={cn(ITEM, "grid aspect-square place-items-center bg-muted text-muted-foreground")}>
            <HugeiconsIcon icon={UnavailableIcon} strokeWidth={1.5} className="size-5" />
          </span>
        </Choice>
      )}
      {items.map(artwork => (
        <Choice key={artwork.id} label={artwork.title} value={artwork.id} onDoubleClick={onCommit}>
          <ArtworkArt artwork={artwork.id} color={color} variant={variant} className={cn(ITEM, variant === "tile" ? "aspect-square" : "h-full")}>
            <Check />
          </ArtworkArt>
        </Choice>
      ))}
    </RadioGroupPrimitive.Root>
  );
}

function Choice({ label, value, onDoubleClick, children }: { label: string; value: string; onDoubleClick?: () => void; children: React.ReactElement }) {
  return (
    <Tooltip delayDuration={500}>
      <TooltipTrigger asChild>
        <RadioGroupPrimitive.Item value={value} aria-label={label} onDoubleClick={onDoubleClick} asChild>{children}</RadioGroupPrimitive.Item>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function Check() {
  return (
    <span className="absolute start-1.5 top-1.5 hidden size-5 place-items-center rounded-full bg-primary text-primary-foreground [[aria-checked=true]>&]:grid">
      <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} className="size-3.5" />
    </span>
  );
}
