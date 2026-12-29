import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { HugeiconsIcon } from "@hugeicons/react";
import { Tick02Icon, Ticket01Icon } from "@hugeicons/core-free-icons";
import { cn } from "cn";
import { COUPON_COLORS, type CouponColor, type CouponType } from "./types";

/**
 * The coupon palette, matching the instructor companion: `tone` colors text and glyphs, `tint` fills tickets and tags,
 * `fill` is the swatch. Green is the Edra accent; the others use the companion's light and dark values. Every tone
 * keeps at least 4.5:1 contrast on its tint in both themes.
 */
const PALETTE: Record<CouponColor, { tone: string; tint: string; fill: string; checked: string }> = {
  green: { tone: "text-[#00692E] dark:text-[#6FD99A]", tint: "bg-[#E3F0E8] dark:bg-[#0F2419]", fill: "bg-primary", checked: "data-[state=checked]:border-primary" },
  lilac: { tone: "text-[#6D4FC2] dark:text-[#B4A0FF]", tint: "bg-[#EFEAFC] dark:bg-[#221A3A]", fill: "bg-[#6D4FC2] dark:bg-[#B4A0FF]", checked: "data-[state=checked]:border-[#6D4FC2] dark:data-[state=checked]:border-[#B4A0FF]" },
  blue: { tone: "text-[#1D5FD1] dark:text-[#8DB4FF]", tint: "bg-[#E6EEFC] dark:bg-[#14213A]", fill: "bg-[#1D5FD1] dark:bg-[#8DB4FF]", checked: "data-[state=checked]:border-[#1D5FD1] dark:data-[state=checked]:border-[#8DB4FF]" },
  amber: { tone: "text-[#9A5B00] dark:text-[#FDB863]", tint: "bg-[#FBF0DC] dark:bg-[#33240D]", fill: "bg-[#9A5B00] dark:bg-[#FDB863]", checked: "data-[state=checked]:border-[#9A5B00] dark:data-[state=checked]:border-[#FDB863]" },
  rose: { tone: "text-[#C0305A] dark:text-[#FF8FB0]", tint: "bg-[#FCE7EE] dark:bg-[#3A1622]", fill: "bg-[#C0305A] dark:bg-[#FF8FB0]", checked: "data-[state=checked]:border-[#C0305A] dark:data-[state=checked]:border-[#FF8FB0]" },
  teal: { tone: "text-[#0C6F69] dark:text-[#6FD8CF]", tint: "bg-[#DDF3F1] dark:bg-[#0F2E2B]", fill: "bg-[#0F7A73] dark:bg-[#6FD8CF]", checked: "data-[state=checked]:border-[#0F7A73] dark:data-[state=checked]:border-[#6FD8CF]" },
};
const LABEL: Record<CouponColor, string> = { green: "Green", lilac: "Lilac", blue: "Blue", amber: "Amber", rose: "Rose", teal: "Teal" };

export const couponTone = (color: CouponColor) => PALETTE[color];

/** A type without a chosen color alternates green and lilac in list order, as in the companion. */
export function couponColor(type: Pick<CouponType, "color"> | undefined, index: number): CouponColor {
  return type?.color ?? (index % 2 === 0 ? "green" : "lilac");
}

/** The ticket glyph in a tinted well, beside a batch or a type. */
export function CouponTag({ color, className }: { color: CouponColor; className?: string }) {
  const { tone, tint } = PALETTE[color];
  return (
    <span aria-hidden="true" className={cn("flex size-10 shrink-0 items-center justify-center rounded-[0.85rem]", tint, tone, className)}>
      <HugeiconsIcon icon={Ticket01Icon} strokeWidth={1.5} className="size-5" />
    </span>
  );
}

/** The palette as round swatches, one radio each; the chosen one is ringed and ticked. */
export function CouponColorPicker({ label, value, disabled, onChange }: { label: string; value: CouponColor; disabled?: boolean; onChange: (color: CouponColor) => void }) {
  return (
    <RadioGroupPrimitive.Root aria-label={label} value={value} disabled={disabled} className="flex flex-wrap gap-2"
      onValueChange={next => { if ((COUPON_COLORS as readonly string[]).includes(next)) onChange(next as CouponColor); }}>
      {COUPON_COLORS.map(color => (
        <RadioGroupPrimitive.Item key={color} value={color} aria-label={LABEL[color]}
          className={cn("group/swatch flex size-8 items-center justify-center rounded-full border-2 border-transparent p-0.5 outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
            PALETTE[color].checked)}>
          <span className={cn("flex size-full items-center justify-center rounded-full text-background", PALETTE[color].fill)}>
            <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} className="hidden size-3.5 group-data-[state=checked]/swatch:block" aria-hidden="true" />
          </span>
        </RadioGroupPrimitive.Item>
      ))}
    </RadioGroupPrimitive.Root>
  );
}
