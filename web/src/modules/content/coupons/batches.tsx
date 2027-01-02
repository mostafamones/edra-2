import { learningDate } from "../access/types";
import { CouponTag } from "./colors";
import type { CouponBatch, CouponColor } from "./types";

const unusedOf = (batch: CouponBatch) => Math.max(0, batch.quantity - batch.redeemed - batch.revoked);

/** Batches as one grouped list, like the instructor companion: type tag, type and size, when and by whom, unused codes. */
export function CouponBatches({ batches, colorOf }: { batches: CouponBatch[]; colorOf: (typeName: string) => CouponColor }) {
  return (
    <ul aria-label="Coupon batches" className="divide-y divide-border/60 overflow-hidden rounded-lg border bg-transparent">
      {batches.map(batch => {
        const when = [learningDate(batch.created_at), batch.created_by_name].filter(Boolean).join(" · ");
        const unused = unusedOf(batch);
        return (
          <li key={batch.id} className="flex items-center gap-3 px-4 py-3">
            <CouponTag color={colorOf(batch.type_name)} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span dir="auto" className="truncate text-sm font-medium">{batch.type_name} · {batch.quantity}</span>
              <span className="truncate text-xs text-muted-foreground">
                <time dateTime={batch.created_at}>{when}</time>{batch.closed && " · Closed year"}
              </span>
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{unused} unused</span>
          </li>
        );
      })}
    </ul>
  );
}
