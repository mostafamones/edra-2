import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/modules/auth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { IconInfoCircle } from "@/components/shared/icons";
import { unwrapContent } from "../types";
import { loadTaught } from "./actions";
import { taughtQueryKey } from "./types";

/** The existing attendance revision check rejects a review made stale by a content save. */
export function ContentTaughtReview({ academyId, sessionId, correction }: { academyId: string; sessionId: string; correction: boolean }) {
  const { user } = useAuth();
  const query = useQuery({ queryKey: taughtQueryKey(user?.id ?? "", academyId, sessionId), queryFn: async () => unwrapContent(await loadTaught({ academyId, sessionId })), enabled: !!user, refetchOnMount: "always", refetchInterval: 5000, retry: false });
  if (query.isPending) return <p role="status" className="text-sm">Loading taught lessons…</p>;
  if (query.isError) return <div role="alert" className="text-sm text-destructive">Couldn’t refresh taught lessons. <Button size="sm" variant="outline" onClick={() => query.refetch()}>Retry</Button></div>;
  return <div className="flex flex-col gap-2 text-sm"><div className="flex items-center gap-1"><h3 className="text-xs text-muted-foreground">Taught lessons</h3>
      {!correction && <Tooltip delayDuration={500}><TooltipTrigger asChild><button type="button" aria-label="Finalizing locks this lesson list" className="rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"><IconInfoCircle className="size-3.5" aria-hidden="true" /></button></TooltipTrigger><TooltipContent>Finalizing locks this lesson list</TooltipContent></Tooltip>}
    </div>
    {query.data.items.length
      ? <ul className="flex flex-wrap gap-1.5">{query.data.items.map(item => <li key={item.lessonId}><Badge variant="secondary" className="h-7 max-w-64 gap-1.5 px-2.5 text-sm"><span dir="auto" className="truncate">{item.title}</span><span className="text-xs tabular-nums text-muted-foreground">v{item.revision}</span></Badge></li>)}</ul>
      : <p className="text-muted-foreground">None recorded</p>}
  </div>;
}
