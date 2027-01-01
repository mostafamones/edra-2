import { useMemo, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { BellIcon } from "@hugeicons/core-free-icons";
import { cn } from "cn";

import { formatAcademyLong, formatAcademyRelative } from "@/lib/academy-time";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/modules/auth";
import { useConcernPanel } from "@/modules/concerns/shell";

import { useMarkNotificationsRead, useNotificationList, useNotificationUnread } from "../queries";
import { notificationLine } from "../text";
import type { NotificationItem } from "../validation";

/** The staff sidebar bell: concern notifications for the active academy, loaded only while open. */
export function NotificationBell({ className }: { className?: string }) {
  const { activeAcademy, user } = useAuth();
  if (!activeAcademy || !user) return null;
  return <ScopedBell key={`${activeAcademy.id}:${user.id}`} academyId={activeAcademy.id} userId={user.id} className={className} />;
}

function ScopedBell({ academyId, userId, className }: { academyId: string; userId: string; className?: string }) {
  const scope = useMemo(() => ({ academyId, userId }), [academyId, userId]);
  const [open, setOpen] = useState(false);
  const [markFailed, setMarkFailed] = useState(false);
  const panel = useConcernPanel();
  const unread = useNotificationUnread(scope).data?.count ?? 0;
  const list = useNotificationList(scope, open);
  const markRead = useMarkNotificationsRead(scope);
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  const activate = (item: NotificationItem) => {
    setOpen(false);
    if (!item.readAt) void markRead([item.id]);
    void panel?.openConcern({ academyId, concernId: item.concernId, ...(item.messageId && { messageId: item.messageId }) });
  };
  const markAll = async () => { setMarkFailed(!(await markRead())); };

  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); setMarkFailed(false); }}>
      <Tooltip delayDuration={350}><TooltipTrigger asChild><PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} className={cn("relative text-sidebar-foreground/90 dark:text-sidebar-foreground/75", className)}>
          <HugeiconsIcon icon={BellIcon} size={20} strokeWidth={1.5} aria-hidden="true" />
          {unread > 0 && <span aria-hidden="true" className="absolute top-1 end-1 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-4 font-medium text-primary-foreground tabular-nums">{unread > 99 ? "99+" : unread}</span>}
        </Button>
      </PopoverTrigger></TooltipTrigger><TooltipContent>Notifications</TooltipContent></Tooltip>
      <PopoverContent side="top" align="start" sideOffset={12} aria-label="Notifications"
        className="flex w-[min(24rem,calc(100vw-2rem))] max-h-[min(70vh,var(--radix-popover-content-available-height))] flex-col gap-0 p-0">
        <div className="flex items-center justify-between gap-3 border-b px-3 py-2">
          <PopoverTitle className="font-heading text-base font-semibold">Notifications</PopoverTitle>
          {unread > 0 && <Button type="button" variant="ghost" size="xs" onClick={() => void markAll()}>Mark all read</Button>}
        </div>
        {markFailed && <p role="alert" className="px-3 pt-2 text-sm text-destructive">Couldn’t mark notifications read. Try again.</p>}
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1">
          {list.isPending ? (
            <div role="status" aria-label="Loading notifications" className="flex flex-col gap-2 py-2">{[0, 1, 2].map((key) => <Skeleton key={key} className="h-14 rounded-md" />)}</div>
          ) : list.isError && !items.length ? (
            <div role="alert" className="flex items-center justify-between gap-3 px-1.5 py-4 text-sm">Couldn’t load notifications
              <Button variant="outline" size="sm" onClick={() => void list.refetch()} disabled={list.isFetching}>Retry</Button></div>
          ) : !items.length ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No notifications</p>
          ) : (
            <>
              <ul className="divide-y divide-border/60">
                {items.map((item) => {
                  const fresh = !item.readAt;
                  return (
                    <li key={item.id}>
                      <button type="button" onClick={() => activate(item)}
                        className="flex w-full min-w-0 flex-col gap-0.5 rounded-md px-2 py-2.5 text-start outline-none transition-colors hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50">
                        <span className="flex min-w-0 items-center gap-2">
                          {fresh && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-primary" />}
                          <span dir="auto" className={cn("truncate text-sm", fresh ? "font-semibold" : "font-medium")}>{item.concernTitle}</span>
                        </span>
                        <span dir="auto" className="line-clamp-1 text-sm text-muted-foreground">{notificationLine(item)}</span>
                        <time className="text-xs text-muted-foreground tabular-nums" dateTime={item.createdAt} title={formatAcademyLong(item.createdAt)}>{formatAcademyRelative(item.createdAt)}</time>
                        {fresh && <span className="sr-only">Unread</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {list.hasNextPage && <Button variant="ghost" size="sm" className="mx-1.5 my-1" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Show older</Button>}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
