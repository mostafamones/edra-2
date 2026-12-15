import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Notification01Icon } from "@hugeicons/core-free-icons";

import { Segmented } from "@/components/shared/segmented";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { academyDateTime } from "@/lib/academy-time";
import { useCanonicalHref } from "@/modules/navigation";

import { fetchStudentNotes, openStudentNote, reactStudentNote } from "../actions";
import { studentNoteKeys } from "../queries";
import type { StudentNoteGroup } from "../student.server";
import { NoteDialog } from "./note-dialog";
import { NoteList } from "./note-list";

type Filter = "all" | "notes";
type Item = NonNullable<StudentNoteGroup["items"]>[number];

/**
 * The student's Notifications: announcements from every connected academy, newest first per academy. The Notes
 * filter holds announcements (and, later, shared academic notes). Opening one marks it read for this student only.
 */
export function StudentNotifications() {
  const client = useQueryClient();
  const href = useCanonicalHref();
  const [filter, setFilter] = useState<Filter>("all");
  const query = useQuery({ queryKey: studentNoteKeys.list(null), queryFn: () => fetchStudentNotes({}), staleTime: 0 });
  const [opened, setOpened] = useState<Item | null>(null);
  const groups = (query.data?.groups ?? []).filter((group) => group.items === null || group.items.length > 0);
  const academies = new Map((query.data?.groups ?? []).map((group) => [group.academy.slug, group.academy.name]));
  const multiple = academies.size > 1;

  return (
    <main className="page-shell">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
        <Segmented label="Show" value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "notes", label: "Notes" }]} />
      </div>
      {query.isPending ? (
        <div role="status" aria-label="Loading notifications" className="flex flex-col gap-2">{[0, 1, 2].map((key) => <Skeleton key={key} className="h-16 rounded-xl" />)}</div>
      ) : query.isError ? (
        <Alert><AlertTitle className="flex flex-wrap items-center gap-3">Couldn’t load notifications
          <Button variant="outline" size="sm" onClick={() => void query.refetch()} disabled={query.isFetching}>Retry</Button></AlertTitle></Alert>
      ) : groups.length === 0 ? (
        <Empty className="rounded-xl border border-dashed py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon"><HugeiconsIcon icon={Notification01Icon} strokeWidth={1.5} aria-hidden="true" /></EmptyMedia>
            <EmptyTitle>{filter === "notes" ? "No notes" : "No notifications"}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : groups.map((group) => (
        <section key={group.academy.slug} aria-label={group.academy.name} className="flex flex-col gap-2">
          {multiple && <h2 className="font-heading text-lg font-medium">{group.academy.name}</h2>}
          {group.items === null
            ? <Alert><AlertTitle>This academy could not be loaded.</AlertTitle></Alert>
            : <div className="rounded-xl border bg-card px-3"><NoteList items={group.items} onOpen={setOpened} /></div>}
        </section>
      ))}
      <NoteDialog openKey={opened ? `${opened.academySlug}:${opened.id}` : null}
        open={() => openStudentNote({ academySlug: opened!.academySlug, id: opened!.id })}
        react={opened ? (emoji) => reactStudentNote({ academySlug: opened.academySlug, id: opened.id, emoji }) : undefined}
        onClose={() => setOpened(null)}
        onChanged={() => { void client.invalidateQueries({ queryKey: studentNoteKeys.root }); }}
        classHref={(note) => note.class ? `${href("/learn/calendar")}?${new URLSearchParams({ date: academyDateTime(note.class.startsAt).date, ...(opened && multiple ? { academy: opened.academySlug } : {}) })}` : null} />
    </main>
  );
}
