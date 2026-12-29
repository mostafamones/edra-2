import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, Copy01Icon, RepeatIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { cn } from "cn";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { couponTone } from "./colors";
import type { CouponColor } from "./types";

export type TicketType = { key: string; name: string; prefix: string; unused: number; available: number; created: boolean };

/** The copy half's glyph, hint and whether it can be used, as in the companion. */
function ticketState(type: TicketType, flashing: boolean) {
  if (flashing) return { icon: Tick02Icon, hint: "Copied", disabled: false };
  if (!type.created || !type.unused) return { icon: Copy01Icon, hint: "No unused codes", disabled: true };
  if (!type.available) return { icon: RepeatIcon, hint: "Review reuse", disabled: false };
  return { icon: Copy01Icon, hint: "Copy next", disabled: false };
}

/**
 * One coupon type as a ticket, like the instructor companion's. The upper half copies the next code of the rotation
 * every staff member shares; the stub below the perforation generates a batch of the type.
 */
export function CouponTicket({ type, color, flashing, busy, onCopy, onGenerate }: {
  type: TicketType; color: CouponColor; flashing: boolean; busy: boolean; onCopy: () => void; onGenerate?: () => void;
}) {
  const { tone, tint } = couponTone(color);
  const state = ticketState(type, flashing);
  return (
    <div className={cn("relative flex w-56 shrink-0 snap-start flex-col overflow-hidden rounded-[1.25rem]", tint)}>
      <button type="button" disabled={state.disabled || busy} onClick={onCopy}
        aria-label={`${type.name}, ${type.available} of ${type.unused} left, ${state.hint}`}
        className="flex flex-col px-4 pt-3.5 pb-3 text-start outline-none transition-opacity hover:opacity-80 focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50 disabled:cursor-default disabled:hover:opacity-100">
        <span className={cn("flex min-w-0 items-center gap-1.5 text-sm font-medium", tone)}>
          <span dir="auto" className="min-w-0 flex-1 truncate">{type.name}</span>
          <HugeiconsIcon icon={state.icon} strokeWidth={1.5} className="size-[1.125rem] shrink-0" aria-hidden="true" />
        </span>
        <span className="mt-2 flex items-baseline gap-1">
          <span className="font-heading text-[1.625rem] leading-8 font-semibold">{type.available}</span>
          <span className="truncate text-xs text-muted-foreground">of {type.unused} left</span>
        </span>
        <span className={cn("text-xs", state.disabled ? "text-muted-foreground" : tone)}>{state.hint}</span>
      </button>
      {/* The perforation: a dashed line between two notches cut in the page background. */}
      <div aria-hidden="true" className="relative flex h-3.5 items-center">
        <span className={cn("mx-4 h-px flex-1 border-t border-dashed border-current opacity-50", tone)} />
        <span className="absolute -start-[7px] size-3.5 rounded-full bg-background" />
        <span className="absolute -end-[7px] size-3.5 rounded-full bg-background" />
      </div>
      <Tooltip delayDuration={400}>
        <TooltipTrigger asChild>
          <button type="button" disabled={!onGenerate} onClick={onGenerate} aria-label={`Generate ${type.name} coupons`}
            className={cn("flex min-h-11 items-center justify-between px-4 text-sm font-medium tracking-wider outline-none transition-opacity hover:opacity-80 focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50 disabled:opacity-50", tone)}>
            <span>{type.prefix}</span>
            <HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} className="size-[1.0625rem]" aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Generate coupons</TooltipContent>
      </Tooltip>
    </div>
  );
}
