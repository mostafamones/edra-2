import { AcademicNotes } from "@/modules/notes";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { BellIcon } from "@hugeicons/core-free-icons";
import { cn } from "cn";

import { Segmented } from "@/components/shared/segmented";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { fetchStudentNotes, openStudentNote, reactStudentNote } from "../actions";
import { studentNoteKeys } from "../queries";
import type { StudentNoteGroup } from "../student.server";
import { NoteDialog } from "./note-dialog";
import { NoteList } from "./note-list";
import { useStudentAnnouncementUnread } from "./unread";

type Tab = "announcements" | "notes";
type Item = NonNullable<StudentNoteGroup["items"]>[number];

/**
 * The student's Notifications, opened from the sidebar bell: announcements from every connected academy, newest
 * first per academy, and shared academic notes. Only announcements have read receipts.
 */
export function StudentNotifications({ className }: { className?: string }) {
  const client = useQueryClient();
  const unread = useStudentAnnouncementUnread();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("announcements");
  const [opened, setOpened] = useState<Item | null>(null);
  const query = useQuery({ queryKey: studentNoteKeys.list(null), queryFn: () => fetchStudentNotes({}), staleTime: 0, enabled: open });
  const groups = query.data?.groups ?? [];
  const multiple = groups.length > 1;
  const shown = groups.filter((group) => tab === "announcements" ? group.items === null || group.items.length > 0 : group.academic === null || Boolean(group.academic?.length));
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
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
            <Segmented label="Show" value={tab} onChange={setTab} options={[{ value: "announcements", label: "Announcements" }, { value: "notes", label: "Notes" }]} />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1">
            {query.isPending ? (
              <div role="status" aria-label="Loading notifications" className="flex flex-col gap-2 py-2">{[0, 1, 2].map((key) => <Skeleton key={key} className="h-14 rounded-md" />)}</div>
            ) : query.isError ? (
              <div role="alert" className="flex items-center justify-between gap-3 py-4 text-sm">Couldn’t load notifications
                <Button variant="outline" size="sm" onClick={() => void query.refetch()} disabled={query.isFetching}>Retry</Button></div>
            ) : shown.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">{tab === "notes" ? "No notes" : "No notifications"}</p>
            ) : shown.map((group) => (
              <section key={group.academy.slug} aria-label={group.academy.name} className="flex flex-col py-1">
                {multiple && <h3 className="px-1.5 pt-2 text-xs font-medium text-muted-foreground">{group.academy.name}</h3>}
                {tab === "announcements"
                  ? group.items === null
                    ? <p role="alert" className="py-3 text-sm text-muted-foreground">This academy could not be loaded.</p>
                    : <NoteList items={group.items} onOpen={(item) => { setOpen(false); setOpened(item); }} />
                  : <AcademicNotes variant="list" source={{ kind: "portal", academyId: group.academy.id }} initial={group.academic ?? undefined} />}
              </section>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      <NoteDialog openKey={opened ? `${opened.academySlug}:${opened.id}` : null}
        open={() => openStudentNote({ academySlug: opened!.academySlug, id: opened!.id })}
        react={opened ? (emoji) => reactStudentNote({ academySlug: opened.academySlug, id: opened.id, emoji }) : undefined}
        onClose={() => setOpened(null)}
        onChanged={() => { void client.invalidateQueries({ queryKey: studentNoteKeys.root }); }} />
    </>
  );
}
