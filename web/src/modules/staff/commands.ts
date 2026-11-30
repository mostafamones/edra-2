import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import type { StructuredCommand } from "@/lib/commands";
import { phoneSchema } from "@/lib/phone";
import type { AcademyEntry } from "@/modules/academies";
import { accountName } from "@/modules/account/browser";
import { changeStaffMemberRole, createStaffInvitation, restoreStaffMember, suspendStaffMember } from "./actions";
import { ROLE_LABELS } from "./format";
import { canManageMember, invitableRoles, roleChoices, type InvitableRole } from "./permissions";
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
    const suspendedInstructors = members.data?.filter(member => member.role === "instructor" && !!member.suspended_at && canManageMember(academy.role, member.role, userId, member.user_id));
    const name = (id: string) => accountName(members.data?.find(member => member.user_id === id)?.profiles) || "The instructor";
    const member = (id: string | undefined) => members.data?.find(item => item.user_id === id);
    const commands: StructuredCommand[] = [];
    const invitable = invitableRoles(academy.role);
    if (invitable.length) commands.push({
      id: "staff-invite", name: "invite", title: "Invite staff member", keywords: "invite add staff instructor admin phone", submitLabel: "Send invite",
      args: [
        { name: "phone", label: "Phone", kind: "phone", parse: raw => { const result = phoneSchema.safeParse(raw); return result.success ? { value: result.data } : { error: result.error.issues[0]?.message ?? "Enter a valid Egyptian mobile number" }; } },
        { name: "role", label: "Role", kind: "choice", choices: () => invitable.map(role => ({ value: role, label: ROLE_LABELS[role] })) },
      ],
      run: async values => {
        const targetAcademyId = academy.id, role = values.role as InvitableRole;
        const result = await createStaffInvitation({ academyId: targetAcademyId, phone: values.phone, role })
          .catch(() => ({ ok: false as const, message: "Could not create the invitation. Check your connection and try again." }));
        await queryClient.invalidateQueries({ queryKey: staffQueryKeys.invitations(userId, targetAcademyId) });
        if (!result.ok) return { ok: false, message: result.message };
        return { ok: true, message: `Invited ${values.phone} as ${ROLE_LABELS[role]}.`, href: `/${academy.slug}/manage/team` };
      },
    });
    // Promoting and demoting is for Owners and Head Admins only, among the roles their authority covers.
    if (academy.role === "owner" || academy.role === "head_admin") commands.push({
      id: "staff-role", name: "role", title: "Promote or demote staff", keywords: "role promote demote admin head instructor", submitLabel: "Change role",
      args: [
        { name: "member", label: "Member", kind: "choice", choices: () => members.data?.filter(item => roleChoices(academy.role, item.role, userId, item.user_id).length)
          .map(item => ({ value: item.user_id, label: accountName(item.profiles) || "Unnamed", detail: ROLE_LABELS[item.role], avatar: { src: item.avatarUrl } })) },
        { name: "role", label: "Role", kind: "choice", hidden: values => !values.member, choices: values => {
          const target = member(values.member);
          return target && roleChoices(academy.role, target.role, userId, target.user_id).map(role => ({ value: role, label: ROLE_LABELS[role] }));
        } },
      ],
      run: async values => {
        const targetAcademyId = academy.id, label = ROLE_LABELS[values.role as InvitableRole];
        const result = await changeStaffMemberRole(targetAcademyId, values.member, values.role as InvitableRole)
          .catch(() => ({ ok: false as const, message: "Couldn’t update this member. Check your connection and try again." }));
        await queryClient.invalidateQueries({ queryKey: staffQueryKeys.members(userId, targetAcademyId) });
        if (!result.ok) return { ok: false, message: result.message };
        return { ok: true, message: `${accountName(member(values.member)?.profiles) || "The member"} is now ${label}.`, href: `/${academy.slug}/manage/team` };
      },
    });
    commands.push({
      id: "staff-suspend", name: "suspend instructor", title: "Suspend instructor", keywords: "suspend block instructor staff teacher", submitLabel: "Suspend",
      args: [{ name: "instructor", label: "Instructor", kind: "choice", choices: () => instructors?.map(member => ({ value: member.user_id, label: accountName(member.profiles) || "Unnamed", detail: member.profiles.phone ?? undefined, avatar: { src: member.avatarUrl } })) }],
      run: async values => {
        const targetAcademyId = academy.id;
        const result = await suspendStaffMember(targetAcademyId, values.instructor)
          .catch(() => ({ ok: false as const, message: "Couldn’t update this member. Check your connection and try again." }));
        await queryClient.invalidateQueries({ queryKey: staffQueryKeys.members(userId, targetAcademyId) });
        if (!result.ok) return { ok: false, message: result.message };
        return { ok: true, message: result.unchanged ? `${name(values.instructor)} is already suspended.` : `${name(values.instructor)} was suspended.`, href: `/${academy.slug}/manage/team` };
      },
    });
    if (suspendedInstructors?.length) commands.push({
      id: "staff-restore", name: "restore instructor", title: "Restore instructor", keywords: "restore unsuspend reactivate instructor staff teacher", submitLabel: "Restore",
      args: [{ name: "instructor", label: "Instructor", kind: "choice", choices: () => suspendedInstructors.map(member => ({ value: member.user_id, label: accountName(member.profiles) || "Unnamed", detail: member.profiles.phone ?? undefined, avatar: { src: member.avatarUrl } })) }],
      run: async values => {
        const targetAcademyId = academy.id;
        const result = await restoreStaffMember(targetAcademyId, values.instructor)
          .catch(() => ({ ok: false as const, message: "Couldn’t update this member. Check your connection and try again." }));
        await queryClient.invalidateQueries({ queryKey: staffQueryKeys.members(userId, targetAcademyId) });
        if (!result.ok) return { ok: false, message: result.message };
        return { ok: true, message: result.unchanged ? `${name(values.instructor)} is already active.` : `${name(values.instructor)} was restored.`, href: `/${academy.slug}/manage/team` };
      },
    });
    return commands;
  }, [academy, userId, allowed, members.data, queryClient]);
}
