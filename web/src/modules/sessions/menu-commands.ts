import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import type { StructuredCommand } from "@/lib/commands";
import type { AcademyEntry } from "@/modules/academies";
import { endSession } from "./actions";
import { fetchLiveSessions, liveSessionsQueryKey, sessionsRootKey } from "./queries";

/**
 * `/attendance` and `/end` for the search menu, listed only while a session is live.
 */
export function useSessionMenuCommands(academy: AcademyEntry | null, enabled: boolean, navigate: (href: string) => void): StructuredCommand[] {
  const academyId = academy?.id ?? "";
  const queryClient = useQueryClient();
  // Under the live key, so whatever refreshes live sessions refreshes this too.
  // shortcut: first page of live sessions only; page through nextCursor if an academy runs more at once.
  const live = useQuery({ queryKey: [...liveSessionsQueryKey(academyId), "menu"], queryFn: ({ signal }) => fetchLiveSessions(academyId, null, signal),
    enabled: enabled && !!academy, staleTime: 0, retry: false });

  return useMemo(() => {
    const sessions = live.data?.sessions;
    if (!academy || !sessions?.length) return [];
    const href = (id: string) => `/${academy.slug}/attendance/${id}`;
    const choices = () => sessions.map(session => ({ value: session.id, label: session.scheduleTitle, detail: session.groupName ?? session.levelName ?? undefined }));
    return [
      {
        id: "attendance", name: "attendance", title: "Open a live session’s attendance", keywords: "attendance live session roll call حضور", submitLabel: "Open attendance", instant: true,
        args: [{ name: "session", label: "Session", kind: "choice", choices }],
        ...(sessions.length === 1 ? { open: () => navigate(href(sessions[0].id)) } : {}),
        run: async values => ({ ok: true, href: href(values.session), go: true }),
      },
      {
        id: "session-end", name: "end", title: "End a live session", keywords: "end finish stop close session", submitLabel: "End session",
        args: [{ name: "session", label: "Session", kind: "choice", hidden: () => sessions.length === 1, choices }],
        preview: values => {
          const target = sessions.find(session => session.id === (sessions.length === 1 ? sessions[0].id : values.session));
          return target ? `${target.scheduleTitle}${target.groupName ? ` · ${target.groupName}` : ""}` : null;
        },
        run: async values => {
          const sessionId = sessions.length === 1 ? sessions[0].id : values.session;
          const target = sessions.find(session => session.id === sessionId);
          const result = await endSession({ academyId: academy.id, sessionId })
            .catch(() => ({ ok: false as const, message: "Could not end the session. Check your connection and try again." }));
          if (!result.ok) return { ok: false, message: result.message };
          await queryClient.invalidateQueries({ queryKey: sessionsRootKey(academy.id) });
          const title = target?.scheduleTitle ?? "Session";
          return {
            ok: true,
            message: result.outcome === "already_ended" ? "Another staff member already ended this session." : `${title} has ended.`,
            href: `/${academy.slug}/schedules`,
          };
        },
      },
    ];
  }, [academy, live.data, navigate, queryClient]);
}
