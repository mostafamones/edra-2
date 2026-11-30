import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { newUuid } from "@/lib/uuid";
import type { StructuredCommand } from "@/lib/commands";
import type { AcademyEntry } from "@/modules/academies";
import { fetchLiveSessions, liveSessionsQueryKey, sessionsRootKey } from "@/modules/sessions";
import { toDomesticPhone, type StudentIndex } from "@/modules/students";
import { recordCheckIn } from "./actions";
import { attendanceRootKey } from "./queries";

/** `/present` for the search menu: quick check-in for a live session. */
export function useAttendanceMenuCommands(academy: AcademyEntry | null, index: StudentIndex, enabled: boolean): StructuredCommand[] {
  const academyId = academy?.id ?? "";
  const queryClient = useQueryClient();
  const live = useQuery({ queryKey: [...liveSessionsQueryKey(academyId), "menu"], queryFn: ({ signal }) => fetchLiveSessions(academyId, null, signal),
    enabled: enabled && !!academy, staleTime: 0, retry: false });

  return useMemo(() => {
    const sessions = live.data?.sessions;
    if (!academy || !sessions?.length) return [];
    const studentChoices = () => index.rows.filter(row => !row.archived)
      .map(row => ({ value: row.id, label: row.name, detail: row.placement || toDomesticPhone(row.phone), keywords: `${toDomesticPhone(row.phone)} ${row.phone}` }));
    return [{
      id: "attendance-present", name: "present", title: "Check in a student to a live session", keywords: "present check in checkin attendance live", submitLabel: "Check in",
      args: [
        { name: "session", label: "Session", kind: "choice", hidden: () => sessions.length === 1,
          choices: () => sessions.map(session => ({ value: session.id, label: session.scheduleTitle, detail: session.groupName ?? session.levelName ?? undefined })) },
        { name: "student", label: "Student", kind: "choice", choices: studentChoices },
      ],
      run: async values => {
        const sessionId = sessions.length === 1 ? sessions[0].id : values.student ? values.session : sessions[0].id;
        const row = index.rows.find(item => item.id === values.student);
        if (!row) return { ok: false, message: "This student is no longer available." };
        const result = await recordCheckIn({ academyId: academy.id, sessionId, annualStudentRecordId: row.id, idempotencyKey: newUuid() })
          .catch(() => ({ ok: false as const, message: "Could not record check-in. Check your connection and try again." }));
        if (!result.ok) return { ok: false, message: result.message };
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: attendanceRootKey(academy.id) }),
          queryClient.invalidateQueries({ queryKey: sessionsRootKey(academy.id) }),
        ]);
        return { ok: true, message: `${row.name} marked ${result.entry.status}.`, href: `/${academy.slug}/attendance/${sessionId}` };
      },
    } satisfies StructuredCommand];
  }, [academy, live.data, index.rows, queryClient]);
}
