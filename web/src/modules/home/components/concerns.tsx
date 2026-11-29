import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Message01Icon } from "@hugeicons/core-free-icons";
import { HomeEmpty } from "./empty";
import { QueryContent } from "@/components/shared/query-content";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatAcademyRelative } from "@/lib/academy-time";
import { useConcernInbox, useConcernPanel, type ConcernScope } from "@/modules/concerns";
import { focus, heading } from "./shared";

const SHOWN = 6;

/** Latest ongoing concerns the caller takes part in; each opens the concern panel, which rechecks access. The pinned staff room is left out. */
export function HomeConcerns({ scope }: { scope: ConcernScope }) {
  const inbox = useConcernInbox(scope, "ongoing");
  const panel = useConcernPanel();
  const concerns = inbox.data?.pages[0]?.concerns.filter(entry => !entry.pinned).slice(0, SHOWN);
  return <Card aria-labelledby="home-concerns" className="h-full min-w-0 gap-0 rounded-xl py-0 shadow-none">
    <div className="flex items-center justify-between gap-2 border-b px-5 py-4"><h2 id="home-concerns" className={heading}>Concerns</h2></div>
    <QueryContent query={{ ...inbox, error: inbox.error as Error | null, data: concerns }} label="concerns" isEmpty={() => false} emptyTitle="No ongoing concerns">
      {list => list.length ? <ul className="divide-y">{list.map(entry => {
        const last = entry.last?.deleted ? null : entry.last;
        return <li key={entry.id}><button type="button" disabled={!panel} onClick={() => void panel?.openConcern({ academyId: scope.academyId, concernId: entry.id })} className={`flex w-full items-center gap-3 px-5 py-3 text-start transition-colors hover:bg-muted/40 ${focus}`}>
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"><HugeiconsIcon icon={Message01Icon} strokeWidth={1.5} className="size-4" aria-hidden="true" /></span>
          <span className="min-w-0 flex-1">
            <span dir="auto" className={`block truncate text-sm ${entry.unread ? "font-semibold" : "font-medium"}`}>{entry.title}</span>
            <span dir="auto" className="block truncate text-xs text-muted-foreground">{last ? `${last.authorName ? `${last.authorName}: ` : ""}${last.body ?? ""}` : "No messages yet"}</span>
          </span>
          <time dateTime={last?.createdAt ?? entry.updatedAt} className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatAcademyRelative(last?.createdAt ?? entry.updatedAt)}</time>
          {entry.unread > 0 && <Badge className="shrink-0 tabular-nums" aria-label={`${entry.unread} unread messages`}>{entry.unread > 99 ? "99+" : entry.unread}</Badge>}
          <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button></li>;
      })}</ul> : <HomeEmpty icon={Message01Icon} title="No ongoing concerns" className="flex-1" />}
    </QueryContent>
  </Card>;
}
