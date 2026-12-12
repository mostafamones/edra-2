
import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";

export type StatItem = { label: string; value: ReactNode; loading?: boolean };

export function StatStrip({ stats }: { stats: StatItem[] }) {
  return (
    <dl className="grid grid-cols-2 gap-y-3 rounded-xl bg-card py-3 sm:grid-cols-4">
      {stats.map((stat) => (
        <div key={stat.label} className="flex min-w-0 flex-col gap-0.5 px-4 even:border-l sm:not-first:border-l">
          <dt className="text-xs text-muted-foreground">{stat.label}</dt>
          <dd>{stat.loading ? <Skeleton className="my-1 h-5 w-16" /> : <span className="truncate font-heading text-lg font-semibold tracking-tight tabular-nums">{stat.value}</span>}</dd>
        </div>
      ))}
    </dl>
  );
}
