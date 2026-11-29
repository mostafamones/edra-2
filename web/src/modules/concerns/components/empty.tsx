import { Message01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Avatar, AvatarFallback, AvatarGroup, AvatarImage } from "@/components/ui/avatar";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";

type Face = { userId: string; name: string | null; avatarUrl?: string };
const initials = (name: string | null) => (name ?? "Staff").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

/** A chat with no messages yet: who it is with, its name, and a nudge to start. */
export function ConcernEmptyChat({ name, people }: { name: string; people: Face[] }) {
  return <Empty className="flex-1 border-0">
    <EmptyHeader>
      <EmptyMedia>{people.length === 0
        ? <Avatar aria-hidden="true" className="size-16 after:border-0"><AvatarFallback><HugeiconsIcon icon={Message01Icon} strokeWidth={1.5} className="size-7" /></AvatarFallback></Avatar>
        : <AvatarGroup aria-hidden="true">{people.slice(0, 3).map((person) => <Avatar key={person.userId} className="size-16 after:border-0">
          <AvatarImage src={person.avatarUrl} alt="" /><AvatarFallback>{initials(person.name)}</AvatarFallback>
        </Avatar>)}</AvatarGroup>}</EmptyMedia>
      <EmptyTitle dir="auto">{name}</EmptyTitle>
      <EmptyDescription>Be the first to message!</EmptyDescription>
    </EmptyHeader>
  </Empty>;
}
