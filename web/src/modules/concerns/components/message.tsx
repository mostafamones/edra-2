import { useEffect, useRef, useState } from "react";
import { Delete02Icon, Loading03Icon, MoreHorizontalIcon, PencilEdit02Icon, ReplyIcon, SmileIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { useConcernCommands } from "../commands";
import type { ConcernFailure } from "../errors";
import { CONCERN_LIMITS, type ConcernAttachment } from "../contracts";
import { concernEmojiSchema, type ConcernMessage, type ConcernParticipant } from "../validation";
import { QuotedText } from "./quote";
import { RecordCard } from "@/components/shared/records/card";
import { recordKey } from "../records";
import { ConcernAttachments } from "./attachments";
import { ConcernLocalFiles } from "./local";
import type { ConcernUpload } from "./uploads";
import { ConcernBody } from "./body";
import { ConcernIconButton } from "./icon-button";
import { ConcernReceipts } from "./receipts";
import { browserScopeGeneration } from "@/lib/browser-scope";
import { StaffPreview } from "@/modules/staff";

type Commands = ReturnType<typeof useConcernCommands>;
/** Scrolls to a loaded message and highlights it briefly. */
function showOriginal(id: string) {
  const node = [...document.querySelectorAll<HTMLElement>("[data-concern-message]")].find((item) => item.dataset.concernMessage === id);
  if (!node) return;
  node.scrollIntoView?.({ block: "center", behavior: "smooth" });
  node.focus({ preventScroll: true });
  node.dataset.highlighted = "";
  window.setTimeout(() => { delete node.dataset.highlighted; }, 4000);
}

export function ConcernMessageItem({ message, outgoing, first = true, readSeq, academyId, userId, settled, commands, onReply, onEdit, editing = false, participants, receipts, avatarUrls, replyAttachments }: {
  message: ConcernMessage; first?: boolean; readSeq?: number;
  /** Set while this is a local, not yet confirmed send. */
  outgoing?: { failure: ConcernFailure | null; files: ConcernUpload[]; onRetry: () => void; onDiscard: () => void }; academyId: string; userId: string; settled: boolean; commands: Commands; onReply: (message: ConcernMessage) => void;
  /** Opens the message in the main composer; `editing` marks the one open there. */
  onEdit: (message: ConcernMessage) => void; editing?: boolean;
  participants: ConcernParticipant[]; receipts: ConcernParticipant[]; avatarUrls: Record<string, string>;
  /** The quoted message's real attachments, when it is loaded, so the quote can say Image or Document. */
  replyAttachments?: ConcernAttachment[];
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emoji, setEmoji] = useState("");
  const [reactionOpen, setReactionOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const busy = useRef(false);
  const menuFocus = useRef<"reply" | null>(null);
  const own = message.authorId === userId;
  // Only deletion makes a placeholder: a live media-only message has no text.
  const deleted = message.deletedAt !== null;
  const editable = own && now < Date.parse(message.createdAt) + CONCERN_LIMITS.editWindowSeconds * 1000;
  useEffect(() => {
    if (!own || deleted || settled) return;
    const remaining = Date.parse(message.createdAt) + CONCERN_LIMITS.editWindowSeconds * 1000 - Date.now();
    if (remaining <= 0) return;
    const timer = setTimeout(() => setNow(Date.now()), remaining + 1);
    return () => clearTimeout(timer);
  }, [own, deleted, settled, message.createdAt]);
  async function run(action: () => ReturnType<Commands["remove"]>, onSuccess?: () => void, onFailure?: () => void) {
    if (busy.current) return;
    busy.current = true; setPending(true); setError(null);
    const generation = browserScopeGeneration();
    const result = await action();
    busy.current = false;
    if (generation !== browserScopeGeneration()) return;
    setPending(false);
    if (result.ok) onSuccess?.(); else { setError(result.message); onFailure?.(); }
  }
  function react(value: string) {
    if (!concernEmojiSchema.safeParse(value).success) { setError("Choose an emoji."); return; }
    const on = !message.reactions.some((reaction) => reaction.emoji === value && reaction.userIds.includes(userId));
    void run(() => commands.react(message.id, value, on), () => { setReactionOpen(false); setEmoji(""); });
  }
  const author = participants.find((participant) => participant.userId === message.authorId);
  const name = own ? "You" : message.authorName ?? "Staff";
  const time = <time dateTime={message.createdAt} title={new Date(message.createdAt).toLocaleString()} className="text-xs text-muted-foreground">{new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>;
  const mentioned = participants.filter((participant) => message.mentions.includes(participant.userId)).map((participant) => ({ userId: participant.userId, name: participant.name, avatarUrl: avatarUrls[participant.avatarPath ?? ""] }));
  // A send or update shows a spinner, then a brief check once the server confirms it; the text stays solid.
  const working = (!!outgoing && !outgoing.failure) || pending;
  const [confirmed, setConfirmed] = useState<"Sent" | "Saved" | null>(null);
  const wasWorking = useRef<"Sent" | "Saved" | null>(null);
  useEffect(() => {
    const finished = !working && !outgoing && !error && wasWorking.current;
    wasWorking.current = working ? (outgoing ? "Sent" : "Saved") : null;
    if (!finished) return;
    setConfirmed(finished);
    const timer = setTimeout(() => setConfirmed(null), 1500);
    return () => clearTimeout(timer);
  }, [working, outgoing, error]);
  const status = !deleted && (working || confirmed) ? <span role="status" aria-label={working ? (outgoing ? "Sending…" : "Saving…") : confirmed ?? undefined} className="ms-1 inline-flex align-[-3px] text-muted-foreground">
    <HugeiconsIcon icon={working ? Loading03Icon : Tick02Icon} strokeWidth={1.5} aria-hidden="true" className={cn("size-3.5", working && "animate-spin")} /></span> : null;
  const edited = message.editedAt && <span className="ms-1 text-[11px] text-muted-foreground">(edited)</span>;
  // Text only fades while its message waits on its own files to finish uploading.
  const uploading = !!outgoing && !outgoing.failure && outgoing.files.some((file) => file.kind !== "voice" && (file.status === "uploading" || file.status === "verifying"));
  // A one-line message centres its seen heads on that line; anything taller keeps them at the bottom.
  const text = useRef<HTMLDivElement>(null);
  const [oneLine, setOneLine] = useState(false);
  useEffect(() => {
    const element = text.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setOneLine(element.clientHeight <= 24));
    observer.observe(element);
    return () => observer.disconnect();
  }, [deleted]);
  const centered = oneLine && message.reactions.length === 0 && !outgoing?.failure && !error;
  const initials = (message.authorName ?? "Staff").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return <article data-concern-seq={outgoing ? undefined : message.seq} data-concern-read-seq={outgoing ? undefined : readSeq} data-concern-message={message.id} tabIndex={-1}
    className={cn("group/message relative flex min-w-0 flex-wrap gap-x-2 rounded-md px-1 py-0.5 hover:bg-muted/40 data-highlighted:animate-pulse data-highlighted:ring-2 data-highlighted:ring-primary/60 motion-reduce:data-highlighted:animate-none focus-visible:outline-2 focus-visible:outline-ring target:bg-muted", first && "mt-2.5", editing && "bg-muted", message.mentions.includes(userId) && "bg-primary/10 hover:bg-primary/15")}>
    {message.replyTo && <button type="button" className="ms-16 mt-1.5 flex py-1 min-w-0 basis-full items-center gap-1.5 text-start text-xs text-muted-foreground hover:text-foreground"
      aria-label={`Go to replied message from ${message.replyTo.authorId === userId ? "You" : message.replyTo.authorName ?? "Staff"}`} onClick={() => showOriginal(message.replyTo!.id)}>
      <span aria-hidden="true" className="h-2.5 w-8 shrink-0 translate-y-1.5 self-center rounded-ss-md border-s-2 border-t-2" />
      <span className="shrink-0 font-semibold text-foreground" dir="auto">{message.replyTo.authorId === userId ? "You" : message.replyTo.authorName ?? "Staff"}</span>
      <span className="min-w-0 flex-1"><QuotedText single deleted={message.replyTo.deleted} body={message.replyTo.body} media={message.replyTo.media} attachments={replyAttachments} people={participants} /></span>
    </button>}
    <div className={cn("flex w-11 shrink-0 justify-center", first && centered && "items-center")}>{first
      ? <Avatar aria-hidden="true" size="lg" className="after:border-0"><AvatarImage src={avatarUrls[author?.avatarPath ?? ""]} alt="" /><AvatarFallback className="text-xs">{initials}</AvatarFallback></Avatar>
      : <time dateTime={message.createdAt} title={new Date(message.createdAt).toLocaleString()} className="invisible flex h-5 items-center text-[10px] leading-none whitespace-nowrap tabular-nums text-muted-foreground group-hover/message:visible">{new Date(message.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>}</div>
    <div className="flex min-w-0 flex-1 flex-col">
      {first && <div className="mb-0.5 flex items-baseline gap-2">{own
        ? <span className="font-heading text-sm font-semibold break-words" dir="auto">{name}</span>
        : <StaffPreview userId={message.authorId} name={name} avatarUrl={avatarUrls[author?.avatarPath ?? ""]} className="font-heading text-sm font-semibold text-foreground" />}{time}</div>}
      <div ref={text} className={cn("min-w-0 text-sm transition-opacity", uploading && "opacity-70", deleted && "italic text-muted-foreground")}>
        {deleted ? "Message deleted" : message.body !== null && <ConcernBody body={message.body} scope={{ academyId, userId }} mentions={mentioned} suffix={<>{edited}{status}</>} />}
        {!deleted && message.records.length > 0 && <ul aria-label="Records" className="my-1 flex flex-col gap-1.5">
          {message.records.map((record) => <li key={recordKey(record)}><RecordCard academyId={academyId} record={record} variant="inline" /></li>)}
        </ul>}
        {!deleted && <div className={cn(message.body === null && "flex items-center gap-1")}>
          <div className="min-w-0">{outgoing ? <ConcernLocalFiles label="Attachments" files={outgoing.files} /> : <ConcernAttachments attachments={message.attachments} academyId={academyId} concernId={message.concernId} onReply={settled ? undefined : () => onReply(message)} />}</div>
          {message.body === null && <>{edited}{status}</>}
        </div>}
      </div>
      {!deleted && message.reactions.length > 0 && <div className="-mt-0.5 flex flex-wrap gap-1 pb-1">
        {message.reactions.map((reaction) => {
          const mine = reaction.userIds.includes(userId);
          const people = reaction.userIds.map((id) => participants.find((participant) => participant.userId === id));
          return <Tooltip key={reaction.emoji}><TooltipTrigger asChild><button type="button"
            className={cn("inline-flex h-6 items-center gap-1 rounded-md ps-1.5 pe-1 text-xs disabled:opacity-60", mine ? "bg-background" : "bg-muted hover:bg-muted/70")}
            aria-label={`${reaction.emoji}, ${reaction.userIds.length} reactions`} aria-pressed={mine} disabled={settled} onClick={() => react(reaction.emoji)}>
            <span aria-hidden="true">{reaction.emoji}</span>
            <span className="flex -space-x-1" aria-hidden="true">{people.slice(0, 3).map((person, index) => <Avatar key={person?.userId ?? index} className="after:border-0 size-4"><AvatarImage src={avatarUrls[person?.avatarPath ?? ""]} alt="" /><AvatarFallback className="text-[8px]">{(person?.name ?? "S").slice(0, 1)}</AvatarFallback></Avatar>)}</span>
            {people.length > 3 && <span className="tabular-nums text-muted-foreground" aria-hidden="true">+{people.length - 3}</span>}
          </button></TooltipTrigger><TooltipContent>{people.map((person) => person?.name ?? "Staff").join(", ")}</TooltipContent></Tooltip>;
        })}
      </div>}
      {outgoing?.failure && <div role="alert" className="flex flex-wrap items-center gap-1 px-1 text-xs text-destructive">
        <span>{outgoing.failure.message}</span>
        <Button type="button" size="xs" variant="ghost" onClick={outgoing.onRetry}>Retry send</Button>
        {outgoing.failure.code !== "unavailable" && <Button type="button" size="xs" variant="ghost" onClick={outgoing.onDiscard}>Discard</Button>}
      </div>}
      {error && <p role="alert" className="px-1 text-sm text-destructive">{error}</p>}
    </div>
    {!settled && !deleted && !outgoing && !editing && <div className="absolute end-6 top-0 flex -translate-y-1/2 items-center rounded-md border bg-popover shadow-xs opacity-0 transition-opacity group-hover/message:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100">
      <Popover open={reactionOpen} onOpenChange={setReactionOpen}><PopoverTrigger asChild><ConcernIconButton label="Add reaction" icon={SmileIcon} /></PopoverTrigger><PopoverContent className="w-60" side="top">
        <div className="flex flex-wrap gap-1">{["👍", "❤️", "✅", "👀", "🙏", "🎉"].map((value) => <Button key={value} type="button" variant="ghost" size="icon-sm" aria-label={`React ${value}`} onClick={() => react(value)}>{value}</Button>)}</div>
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); react(emoji); }}><Input aria-label="Emoji" value={emoji} maxLength={16} onChange={(event) => setEmoji(event.target.value)} /><Button type="submit" size="sm" disabled={!emoji}>Add</Button></form>
      </PopoverContent></Popover>
      {editable
        ? <ConcernIconButton label="Edit" icon={PencilEdit02Icon} onClick={() => { onEdit(message); document.getElementById("concern-message")?.focus(); }} />
        : <ConcernIconButton label="Reply" icon={ReplyIcon} onClick={() => { onReply(message); document.getElementById("concern-message")?.focus(); }} />}
      {own && <DropdownMenu><DropdownMenuTrigger asChild><ConcernIconButton label="Message actions" icon={MoreHorizontalIcon} /></DropdownMenuTrigger><DropdownMenuContent align="end" onCloseAutoFocus={(event) => {
        if (!menuFocus.current) return;
        event.preventDefault();
        document.getElementById("concern-message")?.focus();
        menuFocus.current = null;
      }}>
        {editable && <DropdownMenuItem onSelect={() => { menuFocus.current = "reply"; onReply(message); }}><HugeiconsIcon icon={ReplyIcon} strokeWidth={1.5} aria-hidden="true" />Reply</DropdownMenuItem>}
        <DropdownMenuItem variant="destructive" onSelect={() => void run(() => commands.remove(message.id))}><HugeiconsIcon icon={Delete02Icon} strokeWidth={1.5} aria-hidden="true" />Delete</DropdownMenuItem>
      </DropdownMenuContent></DropdownMenu>}
    </div>}
    <div className={cn("w-4 shrink-0 self-end", centered && "flex h-5 items-center")}><ConcernReceipts participants={receipts} avatarUrls={avatarUrls} /></div>
  </article>;
}
