import { useMemo } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Alert02Icon, ArrowRight01Icon, CheckmarkCircle02Icon } from "@hugeicons/core-free-icons";
import Link from "@/components/shared/link";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { formatCairoDate, type AdminOverview } from "../../types";
import { AdminSection } from "../section";

export function OverviewAttention({
  data,
  apiSpike,
  className,
}: {
  data: AdminOverview;
  apiSpike: { requestCount: number; errorRate: number; errors5xx: number } | null;
  className?: string;
}) {
  const items = useMemo(() => {
    const list = [...data.attention];
    if (apiSpike && apiSpike.requestCount >= 10 && (apiSpike.errorRate >= 0.05 || apiSpike.errors5xx >= 5)) {
      list.unshift({
        kind: "api_error_spike",
        academyId: null,
        academyName: "API Health",
        detail: `${(apiSpike.errorRate * 100).toFixed(1)}% error rate (${apiSpike.errors5xx} 5xx)`,
      });
    }
    return list;
  }, [apiSpike, data.attention]);

  return (
    <AdminSection
      title="Needs attention"
      className={className}
      action={items.length > 0 ? <Badge variant="secondary" className="tabular-nums">{items.length}</Badge> : undefined}
    >

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 px-5 py-10 text-center text-sm text-muted-foreground">
          <HugeiconsIcon icon={CheckmarkCircle02Icon} size={24} strokeWidth={1.5} aria-hidden="true" />
          <span>No open billing or error alerts</span>
        </div>
      ) : (
        <ul className="divide-y divide-border/60">
          {items.map((item, idx) => {
            const href = item.kind === "api_error_spike"
              ? "/api-health"
              : item.academyId
                ? `/customers/${item.academyId}`
                : "/customers";
            const label = item.kind === "missing_billing_quantity"
              ? "Missing billing quantity"
              : item.kind === "overdue_follow_up"
                ? "Follow-up due"
                : "API errors elevated";
            return (
              <li key={`${item.kind}-${item.academyId ?? idx}`}>
                <Link href={href} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300">
                    <HugeiconsIcon icon={Alert02Icon} size={16} strokeWidth={1.5} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{item.academyName ?? label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{label} · {item.detail}</span>
                  </span>
                  <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.5} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {data.hoursWatched.trackingStatus !== "active" && (
        <div className="border-t border-border/60 px-4 py-3">
          <Alert className="border-none bg-transparent p-0">
            <AlertTitle className="text-xs font-medium">Hours watched coverage</AlertTitle>
            <AlertDescription className="text-xs text-muted-foreground">
              Started {formatCairoDate(data.hoursWatched.trackingStartDateCairo)} · prior unique-range progress is excluded.
            </AlertDescription>
          </Alert>
        </div>
      )}
    </AdminSection>
  );
}
