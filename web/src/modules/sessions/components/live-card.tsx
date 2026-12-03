import { useInfiniteQuery } from "@tanstack/react-query";
import Link from "@/components/shared/link";
import { useSidebar } from "@/components/ui/sidebar";
import { useCanonicalHref } from "@/modules/navigation";
import { fetchLiveSessions, liveSessionsQueryKey } from "../queries";

/** A bordered sidebar card for the academy's live session, linking to its attendance; nothing when none is live. */
export function LiveSessionCard({ academyId }: { academyId: string }) {
  const href = useCanonicalHref();
  const { setOpenMobile } = useSidebar();
  // Same cache as the sessions page, so both stay in step.
  const live = useInfiniteQuery({
    queryKey: liveSessionsQueryKey(academyId),
    queryFn: ({ pageParam, signal }) => fetchLiveSessions(academyId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: 30_000,
  });
  const sessions = live.data?.pages.flatMap((page) => page.sessions) ?? [];
  const session = sessions[0];
  if (!session) return null;
  const more = sessions.length - 1;

  return (
    <Link
      href={href(`/app/attendance/${session.id}`)}
      onClick={() => setOpenMobile(false)}
      className="flex flex-col gap-0.5 rounded-lg border px-3 py-2.5 text-sm outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50 group-data-[collapsible=icon]:hidden"
    >
      <span className="flex items-center gap-1.5 text-xs font-medium text-primary">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-primary motion-safe:animate-pulse" />
        Live{more > 0 && <span className="font-normal text-muted-foreground"> · +{more} more</span>}
      </span>
      <span dir="auto" className="truncate font-heading font-bold">{session.scheduleTitle}</span>
    </Link>
  );
}
