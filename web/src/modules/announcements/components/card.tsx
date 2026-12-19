import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { AlertCircleIcon, Delete02Icon, PencilEdit02Icon, UserGroupIcon } from "@hugeicons/core-free-icons";
import { cn } from "cn";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatAcademyRelative } from "@/lib/academy-time";
import { RecordCard } from "@/components/shared/records/card";
import { recordKey } from "@/components/shared/records/model";

import { fetchReactors, markAnnouncementRead, reactToAnnouncement } from "../actions";
import { FAILURE_REASONS } from "../errors";
import { announcementKeys } from "../queries";
import type { AnnouncementListItem, ReactionSummary } from "../validation";
import { initials, NoteBody } from "./note";
import { ReactionBar } from "./reactions";
import { StatusBadge } from "./status";

/**
 * One announcement as a preview card: author, time, status, title, message, attached records, audience, read progress and
 * reactions. Edit and Delete (Withdraw once published) appear on hover or focus when the server permits them. Reaction
 * names load on hover for viewers allowed to see them. A received staff announcement is marked read once it is seen.
 */
export function AnnouncementCard({ academyId, userId, item, avatarUrl, onEdit, onRemove }: {
  academyId: string; userId: string; item: AnnouncementListItem; avatarUrl?: string;
  onEdit: (item: AnnouncementListItem) => void; onRemove: (item: AnnouncementListItem) => void;
}) {
  const client = useQueryClient();
  const [reactions, setReactions] = useState<ReactionSummary>(item);
  const [wantNames, setWantNames] = useState(false);
  const names = useQuery({
    queryKey: announcementKeys.reactors(userId, academyId, item.id),
    queryFn: async () => {
      const result = await fetchReactors({ academyId, id: item.id });
      if (!result.ok) throw new Error(result.message);
      return result.data.reduce<Record<string, string[]>>((all, entry) => {
        (all[entry.emoji] ??= []).push(entry.kind === "parent" ? `${entry.name ?? "Student"} (parent)` : entry.name ?? "Unknown");
        return all;
      }, {});
    },
    enabled: wantNames && item.canSeeReactors && reactions.reactions.length > 0, staleTime: 30_000, retry: false,
  });
  const react = useMutation({
    mutationFn: async (emoji: string | null) => { const result = await reactToAnnouncement({ academyId, id: item.id, emoji }); if (!result.ok) throw new Error(result.message); return result.data; },
    onSuccess: (summary) => { setReactions(summary); void client.invalidateQueries({ queryKey: announcementKeys.reactors(userId, academyId, item.id) }); },
    onError: (error) => toast.error(error.message),
  });

  // Received staff announcements are marked read once at least half of the card has been on screen.
  const ref = useRef<HTMLDivElement>(null);
  const marked = useRef(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || !item.unread || marked.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting) || marked.current) return;
      marked.current = true;
      observer.disconnect();
      void markAnnouncementRead({ academyId, id: item.id }).then((result) => {
        if (result.ok) void client.invalidateQueries({ queryKey: announcementKeys.unread(userId, academyId) });
      });
    }, { threshold: 0.5 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [item.unread, item.id, academyId, userId, client]);

  const canEdit = item.actions.edit || item.actions.correct;
  const canRemove = item.actions.delete || item.actions.withdraw;
  const removeLabel = item.actions.withdraw ? "Withdraw" : "Delete";
  const holding = item.publishOn ? item.records.find((record) => recordKey(record) === recordKey(item.publishOn!)) : undefined;
  const when = item.publishedAt ? formatAcademyRelative(item.publishedAt)
    : item.scheduledFor ? `Scheduled ${formatAcademyRelative(item.scheduledFor)}`
    : holding ? `Publishes with ${holding.label ?? "its record"}` : `Updated ${formatAcademyRelative(item.updatedAt)}`;
  const recipients = item.recipients;
  const counted = recipients ? (item.mode === "staff" ? [["staff", "staff"]] as const : [["students", "students"], ["parents", "parent reports"]] as const)
    .filter(([kind]) => item.mode === "staff" || recipients[kind] > 0) : [];

  return (
    <Card ref={ref} className={cn("group/card relative gap-3 p-4", item.state === "withdrawn" && "opacity-70")}>
      <div className="flex items-center gap-2.5">
        <Avatar className="size-8">
          <AvatarImage src={avatarUrl} alt="" />
          <AvatarFallback className="text-xs">{initials(item.author.name)}</AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-2">
            <span dir="auto" className="truncate text-sm font-medium">{item.author.name ?? "Staff"}</span>
            {item.unread && <span aria-label="Unread" className="size-2 shrink-0 rounded-full bg-primary" />}
          </span>
          <span className="truncate text-xs text-muted-foreground tabular-nums">
            {when}{item.editedAt && " · Edited"}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100 pointer-coarse:opacity-100" aria-label="View audience and read progress">
                <HugeiconsIcon icon={UserGroupIcon} strokeWidth={1.5} aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent aria-label="Audience and read progress" align="end" className="max-h-64 w-64 gap-2 overflow-y-auto p-3 text-xs">
              <p dir="auto" className="break-words font-medium">{item.mode === "staff" ? "All staff" : item.audience}</p>
              {!counted.length && item.delivery && item.delivery !== "both" && <p className="text-muted-foreground">{item.delivery === "students" ? "Students" : "Parents"}</p>}
              {counted.map(([kind, label]) => <p key={kind} className="tabular-nums text-muted-foreground">{recipients!.read ? `${recipients!.read[kind]}/${recipients![kind]} ${label} read` : `${recipients![kind]} ${label}`}</p>)}
            </PopoverContent>
          </Popover>
          {canEdit && (
            <Tooltip delayDuration={500}>
              <TooltipTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100 pointer-coarse:opacity-100" aria-label={item.actions.correct ? "Edit announcement" : "Edit"} onClick={() => onEdit(item)}>
                  <HugeiconsIcon icon={PencilEdit02Icon} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Edit</TooltipContent>
            </Tooltip>
          )}
          {canRemove && (
            <Tooltip delayDuration={500}>
              <TooltipTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100 pointer-coarse:opacity-100" aria-label={removeLabel} onClick={() => onRemove(item)}>
                  <HugeiconsIcon icon={Delete02Icon} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{removeLabel}</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        {item.state !== "published" && <span><StatusBadge state={item.state} /></span>}
        <h3 dir="auto" className="font-heading text-base leading-snug font-semibold break-words">{item.title}</h3>
        <div className="text-muted-foreground [&_p]:text-sm"><NoteBody body={item.body} /></div>
      </div>

      {item.state === "failed" && (
        <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
          <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.5} className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {FAILURE_REASONS[item.failure ?? "validation"] ?? FAILURE_REASONS.validation}
        </p>
      )}
      {item.records.length > 0 && (
        <ul aria-label="Attached records" className="flex flex-col gap-1.5">
          {item.records.map((record) => <li key={recordKey(record)} className="min-w-0"><RecordCard academyId={academyId} record={record} variant="inline" /></li>)}
        </ul>
      )}

        {(reactions.reactions.length > 0 || item.actions.react) && (
          <div onPointerEnter={() => setWantNames(true)} onFocus={() => setWantNames(true)}>
            <ReactionBar summary={reactions} names={names.data} pending={react.isPending}
              onReact={item.actions.react ? (emoji) => react.mutate(emoji) : undefined} />
          </div>
        )}
    </Card>
  );
}
