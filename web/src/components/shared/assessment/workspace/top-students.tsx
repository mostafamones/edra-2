import { cardVariant, type CardVariant } from "@/components/shared/card-variant";
import { LateSkeleton } from "@/components/shared/late-skeleton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { rise } from "@/lib/rise";
import { formatScore } from "@/lib/score";
import { cn } from "@/lib/utils";

export type RankedStudent = {
  id: string;
  name: string;
  code: string | null;
  total: string;
  complete: boolean;
};

const percent = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const SHOWN = 5;

export function rankTopStudents(students: RankedStudent[]): RankedStudent[] {
  return [...students]
    .sort((a, b) => Number(b.total) - Number(a.total) || a.name.localeCompare(b.name))
    .slice(0, SHOWN);
}

/** Ranked student rows card shared by the full assessment overview and the Overview sheet tab. */
export function TopStudentsCard({
  students, maxScore, loading = false, onViewAll, variant, className,
}: {
  students?: RankedStudent[];
  maxScore: string;
  loading?: boolean;
  onViewAll: () => void;
  variant?: CardVariant;
  className?: string;
}) {
  const max = Number(maxScore);
  const ranked = students ? rankTopStudents(students) : [];

  const skeleton = (
    <div aria-hidden="true" className="divide-y">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="flex items-center gap-3 px-4 py-2.5">
          <Skeleton className="rise-in h-4 w-4 rounded" style={rise(index + 1)} />
          <Skeleton className="rise-in h-4 flex-1 rounded" style={rise(index + 1)} />
          <Skeleton className="rise-in h-4 w-14 rounded" style={rise(index + 1)} />
        </div>
      ))}
    </div>
  );

  return (
    <section aria-label="Top students" className={cn("flex h-full min-w-0 flex-col", className)}>
      <Card className={cn(cardVariant(variant), "flex h-full flex-col gap-0 overflow-hidden py-0")}>
        <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b px-4">
          <h3 className="text-sm font-medium">Top students</h3>
          <Button variant="ghost" size="xs" className="-mr-1.5 text-muted-foreground" onClick={onViewAll}>View all</Button>
        </div>
        <div className="relative flex flex-1 flex-col">
          <LateSkeleton pending={loading} skeleton={skeleton} />
          {!loading && (ranked.length === 0 ? (
            <Empty className="my-auto border-0 py-6"><EmptyHeader><EmptyTitle className="text-sm">No scores yet</EmptyTitle></EmptyHeader></Empty>
          ) : (
            <ol className="divide-y">
              {ranked.map((student, index) => (
                <li key={student.id} className="flex min-h-13 items-center gap-3 px-4 py-2.5 text-sm">
                  <span className="w-4 shrink-0 text-xs text-muted-foreground tabular-nums">{index + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{student.name}</span>
                    {student.code && <span className="block truncate text-xs text-muted-foreground">{student.code}</span>}
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block text-xs font-medium">
                      {formatScore(student.total)}<span className="font-normal text-muted-foreground"> / {formatScore(maxScore)}</span>
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      {!student.complete ? "In progress" : max > 0 ? `${percent.format((Number(student.total) / max) * 100)}%` : "—"}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          ))}
        </div>
      </Card>
    </section>
  );
}
