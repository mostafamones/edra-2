import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, Calendar03Icon, Clock01Icon, PencilEdit02Icon, UserGroupIcon } from "@hugeicons/core-free-icons";

import { TabbedSheet, TabbedSheetPanel } from "@/components/shared/tabbed-sheet";
import { cardVariant } from "@/components/shared/card-variant";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { formatAcademyDateTime } from "@/lib/academy-time";
import type { AcademyEntry } from "@/modules/academies";
import { useCanonicalHref } from "@/modules/navigation";

import {
  cancelAnnouncementSchedule, deleteAnnouncement, fetchAnnouncement, fetchReactors, markAnnouncementRead, reactToAnnouncement, withdrawAnnouncement,
} from "../actions";
import { FAILURE_REASONS } from "../errors";
import { announcementKeys } from "../queries";
import type { StaffAnnouncement } from "../validation";
import { KIND_LABELS } from "./audience";
import { ClassRow } from "./class-row";
import { initials, NoteBody } from "./note";
import { ReactionBar } from "./reactions";
import { StatusBadge } from "./status";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { resolveProfileAvatars } from "@/modules/account/browser";

type Tab = "announcement" | "reactions" | "history";
type Confirm = "withdraw" | "delete" | "cancel";

/**
 * One announcement for staff: content, audience, linked class, recipient and read counts, reactions and the actions
 * the server permits. Reaction identities load only for viewers the server allows (author, management, staff
 * recipients of a staff announcement). A staff recipient opening a received announcement marks it read.
 */
export function AnnouncementSheet({ academy, userId, id, onClose, onEdit, onCorrect }: {
  academy: AcademyEntry; userId: string; id: string; onClose: () => void;
  onEdit: (announcement: StaffAnnouncement) => void; onCorrect: (announcement: StaffAnnouncement) => void;
}) {
  const client = useQueryClient();
  const href = useCanonicalHref();
  const [tab, setTab] = useState<Tab>("announcement");
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const query = useQuery({
    queryKey: announcementKeys.detail(userId, academy.id, id),
    queryFn: async () => { const result = await fetchAnnouncement({ academyId: academy.id, id }); if (!result.ok) throw Object.assign(new Error(result.message), { code: result.code }); return result.data; },
    retry: false, staleTime: 0,
  });
  const item = query.data;
  const avatarPath = item?.author.avatarPath ?? null;
  const avatar = useQuery({
    queryKey: ["announcement-avatar", userId, avatarPath],
    queryFn: async () => (await resolveProfileAvatars([avatarPath!]))[avatarPath!],
    enabled: Boolean(avatarPath), staleTime: 30 * 60_000, retry: false,
  });
  const refresh = () => client.invalidateQueries({ queryKey: announcementKeys.root(userId, academy.id) });

  const marked = useRef(false);
  useEffect(() => {
    if (!item || marked.current || !item.received || item.state !== "published") return;
    marked.current = true;
    void markAnnouncementRead({ academyId: academy.id, id: item.id }).then((result) => { if (result.ok) {
      void client.invalidateQueries({ queryKey: announcementKeys.unread(userId, academy.id) });
      void client.invalidateQueries({ queryKey: [...announcementKeys.root(userId, academy.id), "list"] });
    } });
  }, [item, academy.id, client, userId]);

  const reactors = useQuery({
    queryKey: announcementKeys.reactors(userId, academy.id, id),
    queryFn: async () => { const result = await fetchReactors({ academyId: academy.id, id }); if (!result.ok) throw new Error(result.message); return result.data; },
    enabled: tab === "reactions" && Boolean(item?.canSeeReactors),
  });
  const react = useMutation({
    mutationFn: async (emoji: string | null) => { const result = await reactToAnnouncement({ academyId: academy.id, id, emoji }); if (!result.ok) throw new Error(result.message); return result.data; },
    onSuccess: (data) => {
      client.setQueryData<StaffAnnouncement>(announcementKeys.detail(userId, academy.id, id), (current) => current && { ...current, ...data });
      void client.invalidateQueries({ queryKey: announcementKeys.reactors(userId, academy.id, id) });
    },
    onError: (error) => toast.error(error.message),
  });
  const change = useMutation({
    mutationFn: async (action: Confirm) => {
      if (!item) throw new Error("Reload and try again.");
      const input = { academyId: academy.id, id: item.id, expectedVersion: item.version };
      const result = action === "withdraw" ? await withdrawAnnouncement(input) : action === "delete" ? await deleteAnnouncement(input) : await cancelAnnouncementSchedule(input);
      if (!result.ok) throw new Error(result.message);
      return action;
    },
    onSuccess: (action) => {
      setConfirm(null);
      toast.success(action === "withdraw" ? "Announcement withdrawn" : action === "delete" ? "Draft deleted" : "Schedule cancelled");
      void refresh();
      if (action === "delete") onClose();
    },
    onError: (error) => { setConfirm(null); toast.error(error.message); void refresh(); },
  });

  const tabs = [
    { value: "announcement" as const, label: "Announcement" },
    ...(item?.canSeeReactors && item.publishedAt ? [{ value: "reactions" as const, label: "Reactions", count: item.reactions.reduce((sum, entry) => sum + entry.count, 0) }] : []),
    ...(item?.manages && item.revisions.length ? [{ value: "history" as const, label: "History", count: item.revisions.length }] : []),
  ];
  const classHref = item?.class?.sessionId ? href(`/app/attendance/${item.class.sessionId}`) : item?.class ? href("/app/calendar") : null;

  return (
    <TabbedSheet title={item?.title ?? "Announcement"} tabs={tabs} tab={tab} onTabChange={setTab} onOpenChange={(open) => { if (!open) onClose(); }} className="w-xl">
      <TabbedSheetPanel value="announcement" className="flex flex-col gap-4">
        {query.isPending ? (
          <div role="status" aria-label="Loading announcement" className="flex flex-col gap-3"><Skeleton className="h-7 w-2/3" /><Skeleton className="h-24" /><Skeleton className="h-16" /></div>
        ) : query.isError ? (
          <Empty><EmptyHeader><EmptyTitle>{query.error.message}</EmptyTitle></EmptyHeader>
            <Button variant="outline" size="sm" onClick={() => void query.refetch()} disabled={query.isFetching}>Retry</Button></Empty>
        ) : item && <>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2"><StatusBadge state={item.state} />{item.editedAt && <Badge variant="outline">Edited</Badge>}</div>
            <h2 dir="auto" className="font-heading text-xl leading-snug font-semibold break-words">{item.title}</h2>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Avatar className="size-6"><AvatarImage src={avatar.data} alt="" /><AvatarFallback className="text-[10px]">{initials(item.author.name)}</AvatarFallback></Avatar>
              <span dir="auto" className="truncate">{item.author.name ?? "Staff"}</span>
            </div>
          </div>
          {item.state === "failed" && (
            <Alert variant="destructive">
              <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} />
              <AlertTitle>Couldn’t publish</AlertTitle>
              <AlertDescription>{FAILURE_REASONS[item.failure ?? "validation"] ?? FAILURE_REASONS.validation}</AlertDescription>
            </Alert>
          )}
          <Card className={`${cardVariant("border")} gap-3 p-4`}>
            <Fact icon={UserGroupIcon}>
              {item.mode === "staff" ? "Staff" : item.targets.map((target) => target.kind === "academy" ? "Entire academy" : `${KIND_LABELS[target.kind]}: ${target.label}`).join(", ")}
              {item.delivery && <span className="text-muted-foreground"> · {item.delivery === "both" ? "Students and parents" : item.delivery === "students" ? "Students" : "Parents"}</span>}
            </Fact>
            <Fact icon={item.state === "scheduled" || item.state === "failed" ? Clock01Icon : Calendar03Icon}>
              {item.publishedAt ? `Published ${formatAcademyDateTime(item.publishedAt)}`
                : item.scheduledFor ? `Scheduled for ${formatAcademyDateTime(item.scheduledFor)}` : `Updated ${formatAcademyDateTime(item.updatedAt)}`}
            </Fact>
            {item.editedAt && <Fact icon={PencilEdit02Icon}>Edited {formatAcademyDateTime(item.editedAt)}{item.editedBy && ` by ${item.editedBy}`}</Fact>}
            {item.withdrawnAt && <Fact icon={AlertCircleIcon}>Withdrawn {formatAcademyDateTime(item.withdrawnAt)}{item.withdrawnBy && ` by ${item.withdrawnBy}`}</Fact>}
            {item.recipients && (
              <dl className="grid grid-cols-3 gap-2 border-t pt-3 text-sm">
                {(item.mode === "staff" ? (["staff"] as const) : (["students", "parents"] as const)).filter((kind) => item.mode === "staff" || item.recipients![kind] > 0).map((kind) => (
                  <div key={kind} className="flex flex-col">
                    <dt className="text-xs text-muted-foreground">{kind === "parents" ? "Parent reports" : kind === "students" ? "Students" : "Staff"}</dt>
                    <dd className="tabular-nums">{item.recipients!.read ? `${item.recipients!.read[kind]} of ${item.recipients![kind]} read` : item.recipients![kind]}</dd>
                  </div>
                ))}
              </dl>
            )}
          </Card>
          <NoteBody body={item.body} />
          {item.class && <ClassRow linked={item.class} href={classHref} />}
          {item.publishedAt && (item.reactions.length > 0 || item.actions.react) && (
            <ReactionBar summary={item} onReact={item.actions.react ? (emoji) => react.mutate(emoji) : undefined} pending={react.isPending} />
          )}
          <div className="flex flex-wrap gap-2 border-t pt-4">
            {item.actions.edit && <Button size="sm" onClick={() => onEdit(item)}>Edit</Button>}
            {item.actions.correct && <Button size="sm" variant="outline" onClick={() => onCorrect(item)}>Correct</Button>}
            {item.actions.cancelSchedule && <Button size="sm" variant="outline" onClick={() => setConfirm("cancel")}>Cancel schedule</Button>}
            {item.actions.withdraw && <Button size="sm" variant="outline" className="text-destructive" onClick={() => setConfirm("withdraw")}>Withdraw</Button>}
            {item.actions.delete && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setConfirm("delete")}>Delete</Button>}
          </div>
        </>}
      </TabbedSheetPanel>
      {item?.canSeeReactors && (
        <TabbedSheetPanel value="reactions">
          {reactors.isPending ? <Skeleton className="h-24" />
            : reactors.isError ? <Alert variant="destructive"><AlertTitle className="flex items-center gap-3">Couldn’t load reactions
                <Button variant="outline" size="sm" onClick={() => void reactors.refetch()}>Retry</Button></AlertTitle></Alert>
            : reactors.data.length === 0 ? <Empty><EmptyHeader><EmptyTitle>No reactions</EmptyTitle></EmptyHeader></Empty>
            : <ul className="divide-y">{reactors.data.map((entry, index) => (
              <li key={index} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="text-lg" aria-hidden="true">{entry.emoji}</span>
                <span dir="auto" className="min-w-0 flex-1 truncate">{entry.name ?? "Unknown"}<span className="sr-only"> reacted {entry.emoji}</span></span>
                <span className="text-xs text-muted-foreground">{entry.kind === "parent" ? "Parent report" : entry.kind === "student" ? "Student" : "Staff"}</span>
              </li>))}</ul>}
        </TabbedSheetPanel>
      )}
      {item?.manages && item.revisions.length > 0 && (
        <TabbedSheetPanel value="history" className="flex flex-col gap-3">
          {item.revisions.map((revision) => (
            <Card key={revision.revision} className={`${cardVariant("border")} gap-2 p-4`}>
              <p className="text-xs text-muted-foreground">Replaced {formatAcademyDateTime(revision.replacedAt)}{revision.replacedBy && ` by ${revision.replacedBy}`}</p>
              <p dir="auto" className="font-medium">{revision.title}</p>
              <NoteBody body={revision.body} />
            </Card>
          ))}
        </TabbedSheetPanel>
      )}
      <AlertDialog open={confirm !== null} onOpenChange={(open) => { if (!open && !change.isPending) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === "withdraw" ? "Withdraw this announcement?" : confirm === "delete" ? "Delete this draft?" : "Cancel this schedule?"}</AlertDialogTitle>
            <AlertDialogDescription>{confirm === "withdraw" ? "Recipients will no longer see it." : confirm === "delete" ? "This can’t be undone." : "It will stay as a draft."}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={change.isPending}>Keep</AlertDialogCancel>
            <AlertDialogAction variant={confirm === "cancel" ? "default" : "destructive"} disabled={change.isPending}
              onClick={(event) => { event.preventDefault(); if (confirm) change.mutate(confirm); }}>
              {change.isPending ? "Working…" : confirm === "withdraw" ? "Withdraw" : confirm === "delete" ? "Delete" : "Cancel schedule"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TabbedSheet>
  );
}

function Fact({ icon, children }: { icon: typeof Calendar03Icon; children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2.5 text-sm">
      <HugeiconsIcon icon={icon} strokeWidth={1.5} className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span dir="auto" className="min-w-0 break-words">{children}</span>
    </p>
  );
}
