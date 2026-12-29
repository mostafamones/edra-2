import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cardVariant } from "@/components/shared/card-variant";
import { cn } from "@/lib/utils";

export const ASSIGNMENT_EDITOR_ASIDE = "md:sticky md:top-[calc(var(--header-height,4rem)+var(--page-padding-y))] md:-mb-(--page-padding-y) md:h-[calc(100svh-var(--header-height,4rem)-var(--page-padding-y)-(--spacing(4)))]";

/** The editor's layout while its claim is opening: question map beside the current question. */
export function StudentAssignmentSkeleton() {
  return (
    <div role="status" aria-busy="true" className="grid items-start gap-6 md:grid-cols-[16rem_minmax(0,1fr)]">
      <span className="sr-only">Opening your work</span>
      <aside className={ASSIGNMENT_EDITOR_ASIDE}>
        <Card className={cn(cardVariant("border"), "h-full gap-0 py-0 max-md:rounded-b-xl md:rounded-b-none md:border-b-0")}>
          <div className="flex flex-col gap-2 border-b p-4"><Skeleton className="h-5 w-3/4" /><Skeleton className="h-4 w-1/2" /></div>
          <div className="flex flex-col gap-4 p-4">
            <Skeleton className="h-4 w-24" />
            <div className="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-1.5">
              {Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="aspect-square rounded-md" />)}
            </div>
          </div>
        </Card>
      </aside>
      <div className="flex min-w-0 flex-col gap-6">
        <Card className={cn(cardVariant("border"), "gap-4 px-5")}>
          <Skeleton className="h-5 w-2/3" />
          {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-11 rounded-lg" />)}
        </Card>
        <div className="flex items-center justify-between gap-2"><Skeleton className="h-9 w-28" /><Skeleton className="h-9 w-24" /></div>
      </div>
    </div>
  );
}
