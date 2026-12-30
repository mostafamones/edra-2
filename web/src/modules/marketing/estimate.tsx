import { useState } from "react";
import { Slider } from "@/components/ui/slider";

export const plan = { base: 2000, extra: 20, share: 0.5, floor: 100, cap: 200 };

const money = new Intl.NumberFormat("en-US");

/** Students covered by the base price: half the academy, never fewer than 100 or more than 200. */
function includedFor(students: number) {
  return Math.min(plan.cap, Math.max(plan.floor, Math.round(students * plan.share)));
}

/** Monthly price for an academy of a given size, worked out on the pricing sheet as the visitor drags. */
export function PriceEstimate() {
  const [students, setStudents] = useState(80);
  const included = Math.min(students, includedFor(students));
  const extra = Math.max(0, students - included);
  const total = plan.base + extra * plan.extra;

  return (
    <div className="px-5 py-4">
      <div className="flex items-baseline justify-between gap-4">
        <label id="estimate-students" className="text-sm text-(--ink-soft)">Your students</label>
        <span className="font-heading text-2xl font-semibold tabular-nums">{students}</span>
      </div>
      <Slider aria-labelledby="estimate-students" min={10} max={500} step={10} value={[students]} onValueChange={([value]) => setStudents(value)}
        className="mt-3 [&_[data-slot=slider-range]]:bg-(--tick) [&_[data-slot=slider-thumb]]:border-(--tick) [&_[data-slot=slider-thumb]]:bg-(--sheet) [&_[data-slot=slider-track]]:bg-(--rule)" />
      <dl className="mt-4 text-sm tabular-nums">
        <div className="flex justify-between border-b border-(--rule) py-2">
          <dt className="text-(--ink-soft)">Included</dt><dd>{included} students</dd>
        </div>
        <div className="flex justify-between border-b border-(--rule) py-2">
          <dt className="text-(--ink-soft)">Extra</dt><dd>{extra} × {plan.extra} EGP</dd>
        </div>
        <div className="flex items-baseline justify-between pt-3" aria-live="polite">
          <dt className="font-medium">Each month</dt>
          <dd className="font-heading text-xl font-semibold">{money.format(total)} EGP</dd>
        </div>
      </dl>
    </div>
  );
}
