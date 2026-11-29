import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import type { StructuredCommand } from "@/lib/commands";
import type { AcademyEntry } from "@/modules/academies";
import { accountName } from "@/modules/account/browser";
import { suspendStaffMember } from "./actions";
import { canManageMember } from "./permissions";
import { fetchTeamMembers, staffQueryKeys } from "./queries";

/** Staff commands for the search menu. Choices follow the team page's authority rules; the server checks again. */
export function useStaffCommands(academy: AcademyEntry | null, userId: string | undefined, enabled: boolean): StructuredCommand[] {
  const academyId = academy?.id ?? "";
  const queryClient = useQueryClient();
  // Instructors cannot manage anyone, so they never load the team for this.
  const allowed = !!academy && !!userId && canManageMember(academy.role, "instructor", userId, "");
  const members = useQuery({ queryKey: staffQueryKeys.members(userId ?? "", academyId), queryFn: ({ signal }) => fetchTeamMembers(academyId, signal), staleTime: 5 * 60_000, enabled: enabled && allowed });

  return useMemo(() => {
    if (!academy || !userId || !allowed) return [];
    const instructors = members.data?.filter(member => member.role === "instructor" && !member.suspended_at && canManageMember(academy.role, member.role, userId, member.user_id));
    const name = (id: string) => accountName(members.data?.find(member => member.user_id === id)?.profiles) || "The instructor";
    return [{
      id: "staff-suspend", name: "suspend instructor", title: "Suspend instructor", keywords: "suspend block instructor staff teacher", submitLabel: "Suspend",
      args: [{ name: "instructor", label: "Instructor", kind: "choice", choices: () => instructors?.map(member => ({ value: member.user_id, label: accountName(member.profiles) || "Unnamed", detail: member.profiles.phone ?? undefined })) }],
      run: async values => {
        const targetAcademyId = academy.id;
        const result = await suspendStaffMember(targetAcademyId, values.instructor)
          .catch(() => ({ ok: false as const, message: "Couldn’t update this member. Check your connection and try again." }));
        await queryClient.invalidateQueries({ queryKey: staffQueryKeys.members(userId, targetAcademyId) });
        if (!result.ok) return { ok: false, message: result.message };
        return { ok: true, message: result.unchanged ? `${name(values.instructor)} is already suspended.` : `${name(values.instructor)} was suspended.`, href: `/${academy.slug}/manage/team` };
      },
    } satisfies StructuredCommand];
  }, [academy, userId, allowed, members.data, queryClient]);
}
