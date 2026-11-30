import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import type { StructuredCommand } from "@/lib/commands";
import { accountName } from "@/modules/account/browser";
import { fetchTeamMembers, staffQueryKeys } from "@/modules/staff";
import { useConcernPanel } from "./components/panel";
import { concernTitleSchema } from "./validation";

const EVERYONE = "everyone";

/** `/concern <title> <people>` for the search menu: opens the panel's new concern at its first message. */
export function useConcernMenuCommands(academyId: string | undefined, userId: string | undefined, enabled: boolean): StructuredCommand[] {
  const panel = useConcernPanel();
  const start = panel?.startConcern;
  const members = useQuery({ queryKey: staffQueryKeys.members(userId ?? "", academyId ?? ""), queryFn: ({ signal }) => fetchTeamMembers(academyId ?? "", signal),
    staleTime: 5 * 60_000, enabled: enabled && !!start && !!academyId && !!userId });

  return useMemo(() => {
    if (!start) return [];
    const others = members.data?.filter(member => !member.suspended_at && member.user_id !== userId);
    return [{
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
    } satisfies StructuredCommand];
  }, [start, members.data, userId]);
}
