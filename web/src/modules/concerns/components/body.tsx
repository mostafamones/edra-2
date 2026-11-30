import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchTeamMembers, StaffPreview, staffQueryKeys } from "@/modules/staff";
import type { ConcernScope } from "../queries";

export type MentionPerson = { userId: string; name: string | null; avatarUrl?: string };

/** How a body stores a mention: the person's id, so a rename shows in every message. */
export const mentionToken = (userId: string) => `<@${userId}>`;

/** Splits a stored body into plain parts and its `<@id>` mentions, named from `people` (an unknown id has no name). */
export function splitMentions(body: string, people: MentionPerson[]) {
  return body.split(/<@([\w-]+)>/).map((part, index) => index % 2
    ? people.find((person) => person.userId === part) ?? { userId: part, name: null }
    : part).filter((part) => part !== "");
}

/** A stored body as plain text, each mention as `@Name`. */
export const mentionText = (body: string, people: MentionPerson[]) =>
  splitMentions(body, people).map((part) => typeof part === "string" ? part : `@${part.name ?? "Staff"}`).join("");

function Mention({ person, scope }: { person: MentionPerson; scope: ConcernScope }) {
  const [open, setOpen] = useState(false);
  const members = useQuery({ queryKey: staffQueryKeys.members(scope.userId, scope.academyId), queryFn: ({ signal }) => fetchTeamMembers(scope.academyId, signal), staleTime: 5 * 60_000, enabled: open });
  const role = members.data?.find((member) => member.user_id === person.userId)?.role;
  const label = person.name ?? "Staff";
  return (
    <StaffPreview
      userId={person.userId}
      name={label}
      avatarUrl={person.avatarUrl}
      role={role}
      onOpenChange={setOpen}
      trigger={<button type="button" className="rounded-md bg-current/15 px-1 font-semibold hover:bg-current/25">@{label}</button>}
    />
  );
}

/** Text stays text. Only explicit HTTP(S) URLs become links and `<@id>` mentions become badges; no HTML or metadata is fetched. */
export function ConcernBody({ body, mentions = [], scope, suffix }: { body: string; mentions?: MentionPerson[]; scope?: ConcernScope; suffix?: ReactNode }) {
  return <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]" dir="auto">{splitMentions(body, mentions).map((part, index) => typeof part !== "string"
    ? scope ? <Mention key={index} person={part} scope={scope} /> : <span key={index} className="font-semibold">@{part.name ?? "Staff"}</span>
    : part.split(/(https?:\/\/[^\s<>]+)/gi).map((piece, inner) => /^https?:\/\//i.test(piece)
      ? <a key={`${index}-${inner}`} href={piece} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{piece}</a> : piece))}{suffix}</p>;
}
