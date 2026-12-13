import { useId, type ReactNode } from "react";
import Link from "@/components/shared/link";
import { Area, AreaChart, YAxis } from "recharts";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Card } from "@/components/ui/card";
import { cardVariant, type CardVariant } from "@/components/shared/card-variant";
import { ChartContainer } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { rise } from "@/lib/rise";
import { cn } from "@/lib/utils";

export type TrendStat = {
  label: string;
  value: string;
  sub: string | null;
  delta?: string | null;
  tone: "up" | "down" | "flat";
  spark: (number | null)[] | null;
  /** A section anchor or page link; `null` uses `onClick` instead. */
  href: string | null;
  onClick?: () => void;
  pending?: boolean;
};

const tones = {
  up: "text-emerald-700 dark:text-emerald-400",
  down: "text-destructive",
  flat: "text-muted-foreground",
};
export const trendTone = (delta: number): TrendStat["tone"] => (delta > 0 ? "up" : delta < 0 ? "down" : "flat");
export const signed = (delta: number) => `${delta > 0 ? "+" : ""}${delta}`;

/** Home-matched headline KPI cards with faint full-bleed trend sparklines. `row` lays them out in one line from `xl`. */
export function TrendCards({ stats, row = false, stacked = false, variant, className }: { stats: TrendStat[]; row?: boolean; stacked?: boolean; variant?: CardVariant; className?: string }) {
  return (
    <div className={cn("grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-2", stacked && "xl:grid-cols-1", row && (stats.length === 4 ? "xl:grid-cols-4" : "xl:grid-cols-3"), className)}>
      {stats.map((stat, index) => (
        // With an odd count (online students) the assessments card leads and spans the full row.
        <Card key={stat.label} className={`rise-in gap-0 rounded-xl p-0 ${cardVariant(variant)} ${stats.length % 2 && index === 0 ? `sm:col-span-2 ${row ? "xl:col-span-1" : ""}` : ""}`} style={rise(index + 2)}>
          {stat.pending ? (
            <div className="flex flex-col gap-2 px-5 pt-4 pb-5" aria-hidden="true">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-9 w-20" />
              <Skeleton className="h-4 w-32" />
            </div>
          ) : (
            <StatLink
              href={stat.href}
              onClick={() => stat.onClick?.()}
              className="group relative isolate flex flex-1 flex-col gap-1.5 text-left overflow-hidden rounded-xl px-5 pt-4 pb-5 outline-none transition-colors hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              {stat.spark && <Spark values={stat.spark} />}
              <span className="relative flex items-center justify-between gap-2 text-sm text-muted-foreground">
                {stat.label}
                <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
              </span>
              <span className="relative block font-heading text-3xl font-semibold tabular-nums tracking-tight">{stat.value}</span>
              <span className={`relative block h-4 text-xs font-medium tabular-nums ${tones[stat.tone]}`}>
                {stat.delta}
                {stat.sub && <span className="font-normal text-muted-foreground">{stat.delta ? ` ${stat.sub}` : stat.sub}</span>}
              </span>
            </StatLink>
          )}
        </Card>
      ))}
    </div>
  );
}

/** An anchor to a page section or the record page, or a button that opens the progress sheet when there is no section to go to. */
function StatLink({ href, onClick, ...props }: { href: string | null; onClick: () => void; className: string; children: ReactNode }) {
  if (!href) return <button type="button" onClick={onClick} {...props} />;
  return href.startsWith("#") ? <a href={href} {...props} /> : <Link href={href} {...props} />;
}

/** Faint full-bleed trend behind KPI figures, matching HomeStats. */
function Spark({ values }: { values: (number | null)[] }) {
  const id = `spark${useId().replace(/:/g, "")}`;
  const series = values.filter((value): value is number => value !== null).map((value, index) => ({ index, value }));
  if (series.length < 2) return null;
  return (
    <ChartContainer
      config={{ value: { label: "Trend", color: "var(--muted-foreground)" } }}
      className="pointer-events-none absolute right-0 bottom-0 -z-10 aspect-auto h-12 w-4/5 [mask-image:linear-gradient(to_right,transparent,black_45%)]"
      aria-hidden="true"
    >
      <AreaChart accessibilityLayer={false} data={series} margin={{ top: 4, right: 0, bottom: 6, left: 0 }}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-value)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--color-value)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <YAxis hide domain={[0, 100]} />
        <Area dataKey="value" type="monotone" stroke="var(--color-value)" strokeOpacity={0.7} strokeWidth={1.25} fill={`url(#${id})`} connectNulls dot={false} isAnimationActive={false} />
      </AreaChart>
    </ChartContainer>
  );
}
