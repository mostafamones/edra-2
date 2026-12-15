import { cn } from "@/lib/utils";
import { newUuid } from "@/lib/uuid";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Edit02Icon, ArrowUp02Icon, PlusSignIcon, Tick02Icon, UserGroupIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Avatar, AvatarBadge, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Toggle } from "@/components/ui/toggle";
import { accountName } from "@/modules/account/browser";
import { fetchTeamMembers, staffQueryKeys } from "@/modules/staff";
import { useConcernCommands, useCreateConcern } from "../commands";
import type { ConcernFailure } from "../errors";
import type { ConcernScope } from "../queries";
import { CONCERN_TITLE_MAX, type CreateConcernInput, type StartDirectInput } from "../validation";
import { outgoingMessage } from "./conversation";
import { ConcernMessageItem } from "./message";
import { ConcernEmptyChat } from "./empty";
import { useConcernFence } from "./use-fence";
import { ConcernFeedback } from "./feedback";
import { CONCERN_LIMITS } from "../contracts";
import { addRecord, recordKey, recordRef } from "../records";
import type { ConcernLink } from "../validation";
import { RecordCard } from "@/components/shared/records/card";
import { RecordPicker } from "./record-picker";
import { ConcernIconButton } from "./icon-button";
import { ConcernMessageInput, mentionIds, type MentionChoice } from "./mentions";

type Attempt = Omit<CreateConcernInput, "academyId"> | Omit<StartDirectInput, "academyId">;
export type ConcernPerson = { userId: string; name: string | null; avatarUrl?: string };
type Person = ConcernPerson;
const initials = (name: string | null) => (name ?? "Staff").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();

function Face({ person, size }: { person: Person; size?: "sm" | "default" | "lg" }) {
  return <Avatar size={size} aria-hidden="true" className="after:border-0"><AvatarImage src={person.avatarUrl} alt="" /><AvatarFallback>{initials(person.name)}</AvatarFallback></Avatar>;
}

/**
 * Pick a title and people first (or pass `direct` for a private chat, or `draft` from /concern);
 * the chat is created atomically by the first message sent from this draft, which shows at once like any other send.
 */
export type ConcernDraft = { title: string; participantIds: string[]; wholeTeam: boolean };

export function CreateConcern({ scope, isCurrent, onCreated, onTitle, direct, draft }: { scope: ConcernScope; isCurrent: () => boolean; onCreated: (id: string, academyId?: string) => void; onTitle: (title: string | null) => void; direct?: Person; draft?: ConcernDraft }) {
  const isMounted = useConcernFence();
  const members = useQuery({ queryKey: staffQueryKeys.members(scope.userId, scope.academyId), queryFn: ({ signal }) => fetchTeamMembers(scope.academyId, signal), staleTime: 5 * 60_000 });
  const others: Person[] = (members.data ?? []).filter((member) => !member.suspended_at && member.user_id !== scope.userId)
    .map((member) => ({ userId: member.user_id, name: accountName(member.profiles), avatarUrl: member.avatarUrl }));
  const [step, setStep] = useState<"details" | "chat">(direct || draft ? "chat" : "details");
  // Optional concern records, linked in the same transaction as creation.
  const [records, setRecords] = useState<ConcernLink[]>([]);
  const [title, setTitle] = useState(draft?.title ?? "");
  const [selected, setSelected] = useState<string[]>(draft?.participantIds ?? []);
  const [wholeTeam, setWholeTeam] = useState(draft?.wholeTeam ?? false);
  const [body, setBody] = useState("");
  const [mentions, setMentions] = useState<MentionChoice[]>([]);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<ConcernFailure | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const commands = useConcernCommands(scope, attempt?.concernId ?? "");
  const inFlight = useRef(false);
  const input = useRef<HTMLElement>(null);
  const create = useCreateConcern(scope);
  const chosen = direct ? [direct] : others.filter((person) => wholeTeam || selected.includes(person.userId));
  const ready = title.trim().length > 0 && chosen.length > 0;

  useEffect(() => { onTitle(direct ? direct.name ?? "Staff" : step === "chat" ? title.trim() : null); return () => onTitle(null); }, [onTitle, step, title, direct]);

  async function submit(payload: Attempt) {
    if (inFlight.current) return;
    inFlight.current = true; setPending(true); setFailure(null); setAttempt(payload);
    const result = await create(payload);
    inFlight.current = false;
    if (!isCurrent()) return;
    // A private chat that already existed holds the message under its own id.
    if (result.ok) { if (isMounted()) onCreated(result.concernId, result.academyId); return; }
    setPending(false); setFailure(result);
  }

  if (step === "details") return <form className="flex min-h-0 flex-1 flex-col" onSubmit={(event) => { event.preventDefault(); if (ready) setStep("chat"); }}>
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-4">
      <div className="space-y-2"><Label htmlFor="concern-title">Title</Label><Input id="concern-title" required maxLength={CONCERN_TITLE_MAX} value={title} onChange={(event) => setTitle(event.target.value)} /></div>
      <div className="space-y-3"><span className="text-sm font-medium">People</span>
        {members.isLoading ? <ConcernFeedback>Loading staff…</ConcernFeedback> : members.isError ? <ConcernFeedback retry={() => void members.refetch()}>Could not load staff</ConcernFeedback>
          : <div role="group" aria-label="People" className="grid grid-cols-4 gap-1">
            <Toggle pressed={wholeTeam} onPressedChange={setWholeTeam} aria-label="Everyone" className="h-auto flex-col gap-1.5 px-1 py-2 data-[state=on]:bg-transparent">
              <Avatar size="lg" aria-hidden="true" className={cn("after:border-0", wholeTeam ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : undefined)}>
                <AvatarFallback><HugeiconsIcon icon={UserGroupIcon} strokeWidth={1.5} className="size-5" /></AvatarFallback>
                {wholeTeam && <AvatarBadge><HugeiconsIcon icon={Tick02Icon} strokeWidth={1.5} /></AvatarBadge>}
              </Avatar>
              <span className="w-full truncate text-xs font-normal">Everyone</span>
            </Toggle>
            {others.map((person) => {
              const on = wholeTeam || selected.includes(person.userId);
              return <Toggle key={person.userId} pressed={on} disabled={wholeTeam} aria-label={person.name ?? "Staff"} className="h-auto flex-col gap-1.5 px-1 py-2 data-[state=on]:bg-transparent disabled:opacity-100"
                onPressedChange={(pressed) => setSelected((current) => pressed ? [...current, person.userId] : current.filter((id) => id !== person.userId))}>
                <Avatar size="lg" aria-hidden="true" className={cn("after:border-0", on ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : "opacity-70")}>
                  <AvatarImage src={person.avatarUrl} alt="" /><AvatarFallback>{initials(person.name)}</AvatarFallback>
                  {on && <AvatarBadge><HugeiconsIcon icon={Tick02Icon} strokeWidth={1.5} /></AvatarBadge>}
                </Avatar>
                <span className="w-full truncate text-xs font-normal" dir="auto">{person.name?.split(/\s+/)[0] ?? "Staff"}</span>
              </Toggle>;
            })}
          </div>}
      </div>
      <section className="space-y-2" aria-labelledby="concern-new-records">
        <div className="flex items-center justify-between gap-2">
          <h3 id="concern-new-records" className="text-sm font-medium">Linked records</h3>
          <RecordPicker scope={scope} concernId={null} chosen={records} onPick={(record) => setRecords((current) => addRecord(current, record, CONCERN_LIMITS.recordsPerConcern))}>
            <Button type="button" size="sm" variant="ghost" disabled={records.length >= CONCERN_LIMITS.recordsPerConcern}>
              <HugeiconsIcon icon={PlusSignIcon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />Link a record
            </Button>
          </RecordPicker>
        </div>
        {records.length > 0 && <ul className="space-y-1.5">{records.map((record) => <li key={recordKey(record)}>
          <RecordCard academyId={scope.academyId} record={record} variant="inline" className="max-w-none"
            onRemove={() => setRecords((current) => current.filter((item) => recordKey(item) !== recordKey(record)))} />
        </li>)}</ul>}
      </section>
    </div>
    <div className="flex items-center gap-3 border-t p-4">
      {chosen.length > 0 && <AvatarGroup aria-hidden="true">{chosen.slice(0, 4).map((person) => <Face key={person.userId} person={person} size="sm" />)}{chosen.length > 4 && <AvatarGroupCount className="size-6 text-xs">+{chosen.length - 4}</AvatarGroupCount>}</AvatarGroup>}
      <div className="flex-1" />
      <Button type="submit" disabled={!ready}>Continue</Button>
    </div>
  </form>;

  const locked = pending || attempt !== null;
  const participants = chosen.map(({ userId, name, avatarUrl }) => ({ userId, name, avatarUrl }));
  const me = (members.data ?? []).find((member) => member.user_id === scope.userId);
  // The opening message itself carries no message records; concern records are linked to the concern.
  const sent = attempt && outgoingMessage({ ...attempt, records: [], replyToId: null, attachmentIds: [] }, { reply: null }, attempt.concernId, scope.userId, me ? accountName(me.profiles) : null);
  return <div className="flex min-h-0 flex-1 flex-col">
    {!direct && <div className="flex items-center gap-2 border-b px-4 pb-3">
      <AvatarGroup aria-label={chosen.map((person) => person.name ?? "Staff").join(", ")}>{chosen.slice(0, 6).map((person) => <Face key={person.userId} person={person} size="sm" />)}{chosen.length > 6 && <AvatarGroupCount className="size-6 text-xs">+{chosen.length - 6}</AvatarGroupCount>}</AvatarGroup>
      <div className="flex-1" />
      <ConcernIconButton label="Edit details" icon={Edit02Icon} disabled={locked} onClick={() => setStep("details")} />
    </div>}
    {/* Same layout as the conversation, so the hand-off once the chat exists does not move anything. */}
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2"><div className="flex min-h-full flex-col justify-end pb-4">
      {!sent && <ConcernEmptyChat name={direct?.name ?? (title.trim() || "Staff")} people={chosen} />}
      {sent && <ConcernMessageItem message={sent} academyId={scope.academyId} userId={scope.userId} settled={false} commands={commands} onReply={() => undefined} onEdit={() => undefined}
        participants={me ? [{ userId: me.user_id, name: accountName(me.profiles), avatarPath: me.profiles.avatar_path, lastReadSeq: 0, readAt: null }] : []} receipts={[]}
        avatarUrls={me?.avatarUrl && me.profiles.avatar_path ? { [me.profiles.avatar_path]: me.avatarUrl } : {}}
        outgoing={{ failure, files: [], onRetry: () => void submit(attempt), onDiscard: () => { setBody(attempt.body); setAttempt(null); setFailure(null); input.current?.focus(); } }} />}
    </div></div>
    <form className="shrink-0 space-y-1.5 px-3 pt-2 pb-3" onSubmit={(event) => {
      event.preventDefault();
      if (!body.trim() || locked) return;
      const ids = { concernId: newUuid(), messageId: newUuid(), body, mentions: mentionIds(body, mentions) };
      setBody("");
      void submit(direct ? { ...ids, userId: direct.userId } : { ...ids, title: title.trim(), participantIds: selected, wholeTeam, records: records.map(recordRef) });
    }}>
      <ConcernMessageInput id="concern-message" label="Message" autoFocus={step === "chat"} inputRef={input} value={body} onChange={setBody} disabled={locked} participants={participants}
        onMention={(participant) => setMentions((current) => [...current.filter((entry) => entry.userId !== participant.userId), participant])}
       >
        <ConcernIconButton label="Send message" icon={ArrowUp02Icon} type="submit" variant={body.trim() && !locked ? "default" : "ghost"} className="rounded-md" disabled={!body.trim() || locked} />
      </ConcernMessageInput>
    </form>
  </div>;
}
