import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/modules/auth";

import { fetchStudentUnread, fetchUnread } from "../actions";
import { announcementKeys, studentNoteKeys } from "../queries";

/** The staff member's unread received staff announcements in the active academy, for navigation badges. */
export function useStaffAnnouncementUnread() {
  const { user, activeAcademy } = useAuth();
  const query = useQuery({
    queryKey: announcementKeys.unread(user?.id ?? "", activeAcademy?.id ?? ""),
    queryFn: async () => { const result = await fetchUnread({ academyId: activeAcademy!.id }); if (!result.ok) throw new Error(result.message); return result.data; },
    enabled: Boolean(user && activeAcademy), refetchInterval: 120_000,
  });
  return query.data ?? 0;
}

/** The student's unread announcements across connected academies. */
export function useStudentAnnouncementUnread() {
  const query = useQuery({ queryKey: studentNoteKeys.unread, queryFn: () => fetchStudentUnread(), refetchInterval: 120_000, retry: false });
  return query.data ?? 0;
}
