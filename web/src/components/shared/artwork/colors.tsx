import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { RotateLeft01Icon } from "@hugeicons/core-free-icons";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";

import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ARTWORK_COLORS, effectiveArtworkColor, hexToOklch, normalizeHex, oklchToHex } from "@/lib/artwork";
import { cn } from "@/lib/utils";

const RAINBOW = "conic-gradient(from 90deg, #f43f5e, #f59e0b, #84cc16, #10b981, #06b6d4, #3b82f6, #8b5cf6, #d946ef, #f43f5e)";
const HUE_TRACK = "linear-gradient(90deg, #ff004d, #ff8a00, #d4d400, #00c853, #00bcd4, #2962ff, #aa00ff, #ff004d)";
const RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const CHOSEN = "aria-checked:ring-[1.5px] aria-checked:ring-foreground aria-checked:ring-offset-2 aria-checked:ring-offset-background";

/** Same hue, kept in the lightness and chroma range the palette reads well from. */
function withHue(color: string, hue: number) {
  const [lightness, chroma] = hexToOklch(color);
  return oklchToHex(Math.min(Math.max(lightness, 0.5), 0.62), Math.max(chroma, 0.13), hue);
}

function Tip({ label, children }: { label: string; children: React.ReactNode }) {
  return <Tooltip delayDuration={500}><TooltipTrigger asChild>{children}</TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>;
}

/**
 * Preset swatches, a custom color (hue and hex) and a reset to the artwork's own color, which `null` represents.
 * Custom changes apply when the slider is released or a full hex is typed, so large grids recolor once.
 */
export function ArtworkColors({ value, artwork, onChange, size = "default", disabled }: {
  value: string | null; artwork: string | null; onChange: (color: string | null) => void; size?: "default" | "sm"; disabled?: boolean;
}) {
  const current = effectiveArtworkColor(artwork, value);
  const preset = ARTWORK_COLORS.some(option => option.color === value);
  const custom = value !== null && !preset;
  const dot = size === "sm" ? "size-4.5" : "size-5";
  const [hue, setHue] = useState(() => Math.round(hexToOklch(current)[2]));
  const [hex, setHex] = useState(current);
  const sync = (color: string) => { setHue(Math.round(hexToOklch(color)[2])); setHex(color); };
  const pending = withHue(current, hue);
  return (
    <div className={cn("flex items-center", size === "sm" ? "gap-1.5" : "gap-2")}>
      <RadioGroupPrimitive.Root aria-label="Color" value={preset ? value! : ""} onValueChange={onChange} disabled={disabled} className={cn("flex items-center", size === "sm" ? "gap-1.5" : "gap-2")}>
        {ARTWORK_COLORS.map(option => (
          <Tip key={option.color} label={option.label}>
            <RadioGroupPrimitive.Item value={option.color} aria-label={option.label} style={{ background: option.color }}
              className={cn("shrink-0 rounded-full disabled:opacity-50", dot, RING, CHOSEN)} />
          </Tip>
        ))}
      </RadioGroupPrimitive.Root>
      <Popover onOpenChange={open => open && sync(current)}>
        <Tip label="Custom color">
          <PopoverTrigger asChild>
            <button type="button" aria-label="Custom color" aria-pressed={custom} disabled={disabled} style={{ background: RAINBOW }}
              className={cn("relative grid shrink-0 place-items-center rounded-full disabled:opacity-50", dot, RING,
                custom && "ring-[1.5px] ring-foreground ring-offset-2 ring-offset-background")}>
              {custom && <span className="size-2.5 rounded-full" style={{ background: value! }} />}
            </button>
          </PopoverTrigger>
        </Tip>
        <PopoverContent align="end" className="w-56 gap-3 p-3">
          <Slider aria-label="Hue" min={0} max={359} step={1} value={[hue]}
            onValueChange={([next]) => { setHue(next); setHex(withHue(current, next)); }}
            onValueCommit={([next]) => onChange(withHue(current, next))}
            className="[&_[data-slot=slider-range]]:bg-transparent [&_[data-slot=slider-thumb]]:size-4.5! [&_[data-slot=slider-thumb]]:border-2 [&_[data-slot=slider-thumb]]:border-white [&_[data-slot=slider-thumb]]:shadow-md [&_[data-slot=slider-track]]:h-3! [&_[data-slot=slider-track]]:[background:var(--hue-track)]"
            style={{ ["--hue-track" as string]: HUE_TRACK }} />
          <div className="flex items-center gap-2">
            <span className="size-8 shrink-0 rounded-md" style={{ background: normalizeHex(hex) ?? pending }} aria-hidden="true" />
            <Input aria-label="Hex color" value={hex} maxLength={7} spellCheck={false} dir="ltr" className="font-mono"
              onChange={event => {
                const next = event.target.value.trim().toLowerCase();
                setHex(next);
                const valid = /^#[0-9a-f]{6}$/.test(next) && normalizeHex(next);
                if (valid) { setHue(Math.round(hexToOklch(valid)[2])); onChange(valid); }
              }} />
          </div>
        </PopoverContent>
      </Popover>
      <Tip label="Reset color">
        <button type="button" aria-label="Reset color" aria-pressed={value === null} disabled={disabled} onClick={() => onChange(null)}
          className={cn("grid shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50 aria-pressed:bg-muted aria-pressed:text-foreground",
            size === "sm" ? "size-6" : "size-7", RING)}>
          <HugeiconsIcon icon={RotateLeft01Icon} strokeWidth={1.5} className="size-4" />
        </button>
      </Tip>
    </div>
  );
}
