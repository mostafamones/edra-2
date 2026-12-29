import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowUpRight01Icon, Message01Icon } from "@hugeicons/core-free-icons";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { HomeEmpty } from "./empty";
import { Kbd } from "@/components/ui/kbd";
import { QueryContent } from "@/components/shared/query-content";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatAcademyRelative } from "@/lib/academy-time";
import { resolveProfileAvatars } from "@/modules/account/browser";
import { concernKeys, useConcernInbox, useConcernPanel, type ConcernScope } from "@/modules/concerns";
import { concernName } from "@/modules/concerns/components/title";
import { heading } from "./shared";

const SHOWN = 6;

/** Latest ongoing concerns the caller takes part in; each opens the concern panel, which rechecks access. The pinned staff room is left out. */
export function HomeConcerns({ scope }: { scope: ConcernScope }) {
  const inbox = useConcernInbox(scope, "ongoing");
  const panel = useConcernPanel();
  const concerns = inbox.data?.pages[0]?.concerns.filter(entry => !entry.pinned).slice(0, SHOWN);
  const paths = [...new Set(concerns?.flatMap(entry => entry.participants.map(person => person.avatarPath).filter((path): path is string => !!path)) ?? [])].sort();
  const avatars = useQuery({
    queryKey: [...concernKeys.inbox(scope, "ongoing"), "avatars", paths],
    queryFn: () => resolveProfileAvatars(paths),
    enabled: paths.length > 0,
    staleTime: 45 * 60_000,
    gcTime: 50 * 60_000,
  });
  return <Card aria-labelledby="home-concerns" className="h-full min-w-0 gap-0 rounded-xl py-0 dark:shadow-none">
    <div className="flex items-center justify-between gap-2 border-b px-5 py-4"><h2 id="home-concerns" className={heading}>Concerns</h2></div>
    <QueryContent query={{ ...inbox, error: inbox.error as Error | null, data: concerns }} label="concerns" isEmpty={() => false} emptyTitle="No ongoing concerns">
      {list => list.length ? <ul className="divide-y">{list.map(entry => {
        const last = entry.last?.deleted ? null : entry.last;
        const people = entry.direct ? entry.participants.filter(person => person.userId !== scope.userId).slice(0, 1) : entry.participants.slice(0, 2);
        const initials = (name: string | null) => (name ?? "Staff").split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
        const title = concernName(entry, scope.userId);
        const open = () => void panel?.openConcern({ academyId: scope.academyId, concernId: entry.id });
        return <li key={entry.id}><div className="flex w-full items-center gap-3 px-5 py-4 text-start transition-colors hover:bg-muted/40">
          <span className="relative block size-9 shrink-0" aria-hidden="true">
            {people.length > 0 ? people.map((person, index) => <Avatar key={person.userId} className={`absolute after:border-0 ring-2 ring-background ${people.length === 1 ? "inset-0 size-9" : index === 0 ? "start-0 top-0 size-6" : "end-0 bottom-0 size-6"}`}>
              <AvatarImage src={avatars.data?.[person.avatarPath ?? ""]} alt="" />
              <AvatarFallback className="text-[9px]">{initials(person.name)}</AvatarFallback>
            </Avatar>) : <Avatar className="size-9 after:border-0"><AvatarFallback><HugeiconsIcon icon={Message01Icon} strokeWidth={1.5} className="size-4" /></AvatarFallback></Avatar>}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span dir="auto" className={`min-w-0 truncate text-sm ${entry.unread ? "font-semibold" : "font-medium"}`}>{title}</span>
              <Kbd aria-hidden="true" className="hidden sm:inline-flex">↵</Kbd>
              <Button type="button" variant="ghost" size="icon-xs" className="size-5 shrink-0 rounded-sm text-muted-foreground" aria-label={`Open ${title}`} title={`Open ${title}`} disabled={!panel} onClick={open}>
                <HugeiconsIcon icon={ArrowUpRight01Icon} strokeWidth={1.5} className="size-3.5" aria-hidden="true" />
              </Button>
            </span>
            <span dir="auto" className={`block truncate text-xs ${entry.unread ? "text-foreground" : "text-muted-foreground"}`}>{last ? `${last.authorName ? `${last.authorId === scope.userId ? "You" : last.authorName}: ` : ""}${last.body ?? ""}` : "No messages yet"}</span>
          </span>
          <span className="flex shrink-0 flex-col items-end gap-1 text-xs text-muted-foreground tabular-nums">
            <time dateTime={last?.createdAt ?? entry.updatedAt}>{formatAcademyRelative(last?.createdAt ?? entry.updatedAt)}</time>
            <span>{last?.seq ?? 0} {last?.seq === 1 ? "message" : "messages"}</span>
          </span>
          {entry.unread > 0 && <Badge className="shrink-0 tabular-nums" aria-label={`${entry.unread} unread messages`}>{entry.unread > 99 ? "99+" : entry.unread}</Badge>}
        </div></li>;
      })}</ul> : <HomeEmpty icon={Message01Icon} title="No ongoing concerns" className="flex-1" />}
    </QueryContent>
  </Card>;
}
