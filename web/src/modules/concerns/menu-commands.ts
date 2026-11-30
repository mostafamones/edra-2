import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import type { StructuredCommand } from "@/lib/commands";
import { newUuid } from "@/lib/uuid";
import { accountName } from "@/modules/account/browser";
import { fetchTeamMembers, ROLE_LABELS, staffQueryKeys } from "@/modules/staff";
import { useCreateConcern } from "./commands";
import { useConcernPanel } from "./components/panel";
import { concernTitleSchema } from "./validation";

const EVERYONE = "everyone";

/** `/concern` and `/message` (`/msg`, `/dm`) for the search menu. */
export function useConcernMenuCommands(academyId: string | undefined, userId: string | undefined, enabled: boolean): StructuredCommand[] {
  const panel = useConcernPanel();
  const start = panel?.startConcern;
  const sendDirect = useCreateConcern({ academyId: academyId ?? "", userId: userId ?? "" });
  const members = useQuery({ queryKey: staffQueryKeys.members(userId ?? "", academyId ?? ""), queryFn: ({ signal }) => fetchTeamMembers(academyId ?? "", signal),
    staleTime: 5 * 60_000, enabled: enabled && !!academyId && !!userId });

  return useMemo(() => {
    if (!academyId || !userId) return [];
    const others = members.data?.filter(member => !member.suspended_at && member.user_id !== userId);
    const peopleChoices = () => others?.map(member => ({
      value: member.user_id, label: accountName(member.profiles) || "Staff", detail: ROLE_LABELS[member.role], avatar: { src: member.avatarUrl },
    }));
    const commands: StructuredCommand[] = [{
      id: "message", name: "message", aliases: ["msg", "dm"], title: "Message a staff member", keywords: "dm direct message msg chat staff", submitLabel: "Send message", instant: true,
      args: [
        { name: "person", label: "Staff member", kind: "choice", choices: peopleChoices },
        { name: "message", label: "Message", kind: "text", parse: raw => {
          const body = raw.trim();
          return !body ? { error: "Enter a message." } : body.length > 2000 ? { error: "Keep the message to 2000 characters or fewer." } : { value: body };
        } },
      ],
      run: async values => {
        const target = others?.find(member => member.user_id === values.person);
        const name = target ? accountName(target.profiles) || "Staff" : "Staff";
        const result = await sendDirect({ userId: values.person, concernId: newUuid(), messageId: newUuid(), body: values.message, mentions: [] })
          .catch(() => ({ ok: false as const, message: "Could not send the message. Check your connection and try again." }));
        if (!result.ok) return { ok: false, message: result.message };
        return { ok: true, message: `Message sent to ${name}.` };
      },
    }];
    if (start) commands.push({
      id: "concern", name: "concern", title: "Start a concern with staff", keywords: "concern issue report raise", submitLabel: "Write first message", instant: true,
      args: [
        { name: "title", label: "Title", kind: "text", parse: raw => { const result = concernTitleSchema.safeParse(raw); return result.success ? { value: result.data } : { error: "Use 1 to 120 characters." }; } },
        { name: "people", label: "People", kind: "choice", multiple: true,
          choices: () => others && [{ value: EVERYONE, label: "Everyone" }, ...others.map(member => ({ value: member.user_id, label: accountName(member.profiles) || "Staff", avatar: { src: member.avatarUrl } }))] },
      ],
      run: async values => {
        const people = values.people.split(",");
        const wholeTeam = people.includes(EVERYONE);
        return { ok: true, after: () => start({ title: values.title, participantIds: wholeTeam ? [] : people, wholeTeam }) };
      },
    });
    return commands;
  }, [academyId, userId, start, members.data, sendDirect]);
}
