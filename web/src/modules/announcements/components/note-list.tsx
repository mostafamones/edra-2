import { HugeiconsIcon } from "@hugeicons/react";
import { Link01Icon } from "@hugeicons/core-free-icons";
import { cn } from "cn";

import { formatAcademyLong, formatAcademyRelative } from "@/lib/academy-time";

import type { NoteItem } from "../validation";

/** Compact announcement rows for recipients: unread dot, title, preview, author and time. Each row opens its note. */
export function NoteList<T extends NoteItem>({ items, onOpen, showRead = true, academyName }: {
  items: T[];
  onOpen: (item: T) => void;
  showRead?: boolean;
  academyName?: (item: T) => string | null;
}) {
  return (
    <ul className="-my-1 divide-y divide-border/60">
      {items.map((item) => {
        const unread = showRead && item.read === false;
        return (
          <li key={item.id}>
            <button type="button" onClick={() => onOpen(item)}
              className="flex w-full min-w-0 items-start rounded-md px-2 py-2.5 text-start outline-none transition-colors hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex min-w-0 items-center gap-2">
                  {unread && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-primary" />}
                  <span dir="auto" className={cn("truncate text-sm", unread ? "font-semibold" : "font-medium")}>{item.title}</span>
                  {item.records.length > 0 && <HugeiconsIcon icon={Link01Icon} strokeWidth={1.5} className="size-3.5 shrink-0 text-muted-foreground" aria-label="Attached records" />}
                </span>
                <span dir="auto" className="line-clamp-1 text-sm text-muted-foreground">{item.preview}</span>
                <span className="text-xs text-muted-foreground tabular-nums" title={formatAcademyLong(item.publishedAt)}>
                  {[academyName?.(item), item.authorName, formatAcademyRelative(item.publishedAt)].filter(Boolean).join(" · ")}
                  {item.editedAt && " · Edited"}
                </span>
              </span>
              {unread && <span className="sr-only">Unread</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
