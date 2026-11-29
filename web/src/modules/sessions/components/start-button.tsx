import { useMemo, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { IconPlayerPlay } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { fetchLiveSessions, liveSessionsQueryKey } from "../queries";
import { StartSessionDialog } from "./start-dialog";

/** "Start session" and its dialog; `defaultOpen` opens the dialog on mount (the Start session links). */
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
      <Button onClick={() => setOpen(true)}><IconPlayerPlay />Start session</Button>
      <StartSessionDialog academyId={academyId} open={open} liveBySchedule={liveBySchedule}
        onOpenChange={(next) => { setOpen(next); if (!next) onClose?.(); }} />
    </>
  );
}
