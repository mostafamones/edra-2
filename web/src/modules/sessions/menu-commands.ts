import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import type { StructuredCommand } from "@/lib/commands";
import type { AcademyEntry } from "@/modules/academies";
import { fetchLiveSessions, liveSessionsQueryKey } from "./queries";

/**
 * `/attendance` for the search menu, listed only while a session is live. With one live session it
 * opens straight away; with several it asks which.
 */
export function useSessionMenuCommands(academy: AcademyEntry | null, enabled: boolean, navigate: (href: string) => void): StructuredCommand[] {
  const academyId = academy?.id ?? "";
  // Under the live key, so whatever refreshes live sessions refreshes this too.
  // shortcut: first page of live sessions only; page through nextCursor if an academy runs more at once.
  const live = useQuery({ queryKey: [...liveSessionsQueryKey(academyId), "menu"], queryFn: ({ signal }) => fetchLiveSessions(academyId, null, signal),
    enabled: enabled && !!academy, staleTime: 0, retry: false });

  return useMemo(() => {
    const sessions = live.data?.sessions;
    if (!academy || !sessions?.length) return [];
    const href = (id: string) => `/${academy.slug}/attendance/${id}`;
    return [{
      id: "attendance", name: "attendance", title: "Open a live session’s attendance", keywords: "attendance live session roll call حضور", submitLabel: "Open attendance", instant: true,
      args: [{ name: "session", label: "Session", kind: "choice",
        choices: () => sessions.map(session => ({ value: session.id, label: session.scheduleTitle, detail: session.groupName ?? session.levelName ?? undefined })) }],
      ...(sessions.length === 1 ? { open: () => navigate(href(sessions[0].id)) } : {}),
      run: async values => ({ ok: true, href: href(values.session), go: true }),
    } satisfies StructuredCommand];
  }, [academy, live.data, navigate]);
}
