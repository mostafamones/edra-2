import { useMemo, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { IconPlus } from "@/components/shared/icons";

import { fetchLiveSessions, liveSessionsQueryKey } from "../queries";
import { StartSessionDialog } from "./start-dialog";

/** A faded, dashed session card that opens the start dialog; `defaultOpen` opens the dialog on mount (the Start session links). */
export function StartSessionButton({ academyId, defaultOpen = false, onClose }: { academyId: string; defaultOpen?: boolean; onClose?: () => void }) {
  const [open, setOpen] = useState(defaultOpen);
  // Same key as the live list elsewhere, so this shares its cache.
  const live = useInfiniteQuery({
    queryKey: liveSessionsQueryKey(academyId),
    queryFn: ({ pageParam, signal }) => fetchLiveSessions(academyId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  const liveBySchedule = useMemo(
    () => new Map(live.data?.pages.flatMap((page) => page.sessions).map((session) => [session.scheduleId, session.id])),
    [live.data],
  );
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="flex min-h-36 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border p-4 text-sm font-medium text-muted-foreground opacity-70 outline-none transition hover:border-foreground/30 hover:text-foreground hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50">
        <IconPlus aria-hidden="true" />Start different session
      </button>
      <StartSessionDialog academyId={academyId} open={open} liveBySchedule={liveBySchedule}
        onOpenChange={(next) => { setOpen(next); if (!next) onClose?.(); }} />
    </>
  );
}
