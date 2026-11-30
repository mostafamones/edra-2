import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** A chat still loading: a few message rows above the composer. */
export function ConcernChatSkeleton({ className }: { className?: string }) {
  return <div role="status" aria-label="Opening concern" className={cn("flex min-h-0 flex-1 flex-col justify-end gap-3 px-3 pb-3", className)}>
    {[["w-2/3", "w-1/3"], ["w-1/2"], ["w-3/5", "w-2/5"]].map((lines, index) => <div key={index} className="flex gap-3">
      <Skeleton className="size-9 shrink-0 rounded-full" />
      <div className="flex-1 space-y-2 py-1">{lines.map((width) => <Skeleton key={width} className={cn("h-3.5", width)} />)}</div>
    </div>)}
    <Skeleton className="h-11 rounded-xl" />
  </div>;
}
