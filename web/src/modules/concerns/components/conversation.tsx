import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy01Icon, Settings02Icon, UserMultipleIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { resolveProfileAvatars } from "@/modules/account/browser";
import { useConcernCommands, useConcernLifecycle, useConcernMedia } from "../commands";
import { useConcernLive } from "../live";
import { concernKeys, isConcernDenied, loadConcernTarget, syncConcernThread, useConcernDetail, useConcernThread, type ConcernScope } from "../queries";
import type { ConcernLink, ConcernMessage } from "../validation";
import { ConcernFeedback } from "./feedback";
import { ConcernComposer, type ConcernSendPayload } from "./composer";
import type { ConcernFailure } from "../errors";
import { concernMediaSummary } from "../media";
import { browserScopeGeneration } from "@/lib/browser-scope";
import { ConcernMessageItem } from "./message";
import { newUuid } from "@/lib/uuid";
import { concernFailure } from "../errors";
import { releasePreviews, transferUpload, type ConcernUpload } from "./uploads";
import { ConcernIconButton } from "./icon-button";
import { ConcernLifecycleForm } from "./lifecycle";
import { ConcernRecordSettings } from "./record-settings";
import { ConcernRecordStrip } from "./record-strip";
import { ConcernPeople } from "./people";
import { ConcernEmptyChat } from "./empty";
import { ConcernChatSkeleton } from "./skeleton";
import { concernName } from "./title";
import { useConcernFence } from "./use-fence";
import { useViewedConcernMessages } from "./use-viewed";
import { useConcernFocusSignal } from "./use-focus-signal";

export type ConcernJump = { messageId: string; seq?: number | null };
/** `toolbar` is the panel header slot beside the close button; the conversation's actions render there while active. */
export function ConcernConversation({ scope, concernId, active, target, onDenied, toolbar, section, setSection }: {
  section: "messages" | "people" | "settings"; setSection: (next: "messages" | "people" | "settings") => void;
  scope: ConcernScope; concernId: string; active: boolean; target: ConcernJump | null; onDenied: () => void; toolbar: HTMLElement | null;
}) {
  const client = useQueryClient();
  const detail = useConcernDetail(scope, concernId, active);
  const denied = isConcernDenied(detail.error);
  const thread = useConcernThread(scope, concernId, active && !!detail.data && !detail.isError);
  const [typing, setTyping] = useState(false);
  const [replyId, setReplyId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [jumping, setJumping] = useState(!!target);
  const [jumpError, setJumpError] = useState<string | null>(null);
  const [readError, setReadError] = useState(false);
  const [readRetry, setReadRetry] = useState(0);
  const isCurrent = useConcernFence();
  const commands = useConcernCommands(scope, concernId, () => { if (isCurrent()) onDenied(); });
  const lifecycle = useConcernLifecycle(scope, concernId, () => { if (isCurrent()) onDenied(); });
  const media = useConcernMedia(scope, concernId, () => { if (isCurrent()) onDenied(); });
  const [deciding, setDeciding] = useState<"settle" | "reopen" | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  // Sends show at once; each stays here until the server's copy is in the thread or it is discarded.
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  const transfers = useRef(new Map<string, AbortController>());
  /** Uploads the message's files, then sends the whole message once every file has landed. */
  async function deliver(item: Outgoing) {
    const key = item.message.id;
    transfers.current.get(key)?.abort();
    const controller = new AbortController();
    transfers.current.set(key, controller);
    const generation = browserScopeGeneration();
    const edit = (change: (entry: Outgoing) => Outgoing) => setOutgoing((list) => list.map((entry) => entry.message.id === key ? change(entry) : entry));
    // A definite refusal renews the id; an uncertain failure reuses it so stored bytes are verified, not sent again.
    let files = item.files.map((file) => file.status === "failed" && !file.reuseId ? { ...file, id: newUuid() } : file);
    const next = { ...item, files, failure: null };
    setOutgoing((list) => list.some((entry) => entry.message.id === key) ? list.map((entry) => entry.message.id === key ? next : entry) : [...list, next]);
    const todo = files.filter((file) => file.status !== "ready");
    if (todo.length) {
      const latest = new Map(files.map((file) => [file.id, file]));
      await Promise.all(todo.map((file) => transferUpload(media, file, controller.signal, (change) => {
        latest.set(file.id, { ...latest.get(file.id)!, ...change });
        if (!controller.signal.aborted && generation === browserScopeGeneration()) edit((entry) => ({ ...entry, files: entry.files.map((current) => current.id === file.id ? latest.get(file.id)! : current) }));
      })));
      if (controller.signal.aborted || generation !== browserScopeGeneration()) return;
      files = files.map((file) => latest.get(file.id)!);
      const failed = files.find((file) => file.status === "failed");
      if (failed) { edit((entry) => ({ ...entry, failure: { ...concernFailure("attachment_unavailable"), message: failed.error ?? "Upload failed. Check your connection and retry." } })); return; }
    }
    const result = await commands.send({ ...item.payload, attachmentIds: files.map((file) => file.id) });
    if (generation !== browserScopeGeneration()) return;
    transfers.current.delete(key);
    if (result.ok) { setOutgoing((list) => list.filter((entry) => entry.message.id !== key)); releasePreviews(files); return; }
    // The server no longer has an attachment: the files upload again under new ids on retry.
    edit((entry) => ({ ...entry, failure: result, files: result.code === "attachment_unavailable" ? files.map((file) => ({ ...file, status: "failed" as const, reuseId: false, error: result.message })) : files }));
  }
  function discard(item: Outgoing) {
    transfers.current.get(item.message.id)?.abort();
    transfers.current.delete(item.message.id);
    setOutgoing((list) => list.filter((entry) => entry !== item));
    releasePreviews(item.files);
    for (const file of item.files) void media.discard(file.id);
  }
  // Settings close themselves once records can no longer be managed (settled, or the role was lost).
  const reading = section === "messages" || (section === "settings" && !(detail.data?.canManage && detail.data.status === "ongoing" && !detail.isError));
  useEffect(() => { if (section === "settings" && reading) setSection("messages"); }, [reading, section, setSection]);
  useConcernFocusSignal(scope, concernId, active && !!detail.data && !detail.isError);
  const live = useConcernLive({ scope, concernId: active && !!detail.data && !detail.isError ? concernId : null, typing: active && reading && !jumping && typing && detail.data?.status === "ongoing" });
  const scroll = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const initialized = useRef(false);
  const previous = useRef({ first: 0, last: 0, height: 0 });
  const consumedTarget = useRef<ConcernJump | null>(null);
  const focusedTarget = useRef<ConcernJump | null>(null);
  const [jumpRetry, setJumpRetry] = useState(0);
  const messages = useMemo(() => thread.data?.messages ?? [], [thread.data?.messages]);
  const version = messages.map((message) => `${message.id}:${message.revision}`).join(",");
  const paths = [...new Set(detail.data?.participants.flatMap((participant) => participant.avatarPath ?? []) ?? [])].sort();
  const avatars = useQuery({ queryKey: [...concernKeys.concern(scope, concernId), "avatars", paths], queryFn: () => resolveProfileAvatars(paths), enabled: active && !!detail.data && !detail.isError && paths.length > 0, staleTime: 45 * 60_000, refetchInterval: 45 * 60_000, gcTime: 50 * 60_000 });
  useEffect(() => { if (denied || isConcernDenied(thread.error) || isConcernDenied(thread.olderError)) onDenied(); }, [denied, thread.error, thread.olderError, onDenied]);

  useLayoutEffect(() => {
    const element = scroll.current;
    if (!active || !element || !messages.length || jumping) return;
    const first = messages[0].seq;
    const last = messages[messages.length - 1].seq;
    if (!initialized.current && !target) {
      element.scrollTop = element.scrollHeight; initialized.current = true;
      const panel = element.closest("[data-concern-panel]");
      if (panel?.contains(document.activeElement)) (panel.querySelector<HTMLElement>("textarea") ?? element).focus({ preventScroll: true });
    }
    else if (previous.current.first && first < previous.current.first) element.scrollTop += element.scrollHeight - previous.current.height;
    else if (pinned.current && last > previous.current.last && consumedTarget.current === target) element.scrollTop = element.scrollHeight;
    previous.current = { first, last, height: element.scrollHeight };
  }, [version, jumping, messages, target, active]);
  // Content that settles after the first paint (avatars, media, fonts, the composer growing) keeps a
  // chat read from the bottom pinned there, so it never opens partway up.
  useEffect(() => {
    const element = scroll.current;
    if (!active || !element?.firstElementChild || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => { if (pinned.current && !jumping) element.scrollTop = element.scrollHeight; });
    observer.observe(element); observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, [active, jumping, reading, detail.isLoading, thread.isLoading]);

  useEffect(() => {
    if (!active || !target || !thread.data || consumedTarget.current === target) return;
    let cancelled = false;
    const current = () => !cancelled && isCurrent();
    const jump = async () => {
      setJumping(true); setJumpError(null);
      try {
        await loadConcernTarget(client, scope, concernId, target, current);
        if (!current()) return;
        // Move focus after React commits the loaded messages.
        consumedTarget.current = target;
        pinned.current = false;
      } catch (error) {
        if (!current()) return;
        if (isConcernDenied(error)) onDenied();
        else setJumpError("Could not open this message. Retry or return to the conversation.");
      } finally { if (current()) setJumping(false); }
    };
    void jump();
    return () => { cancelled = true; };
    // The target is a deliberate selection, not a background thread revision.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, target, !!thread.data, jumpRetry, client, scope, concernId, isCurrent, onDenied]);
  useLayoutEffect(() => {
    if (jumping || !target || consumedTarget.current !== target || focusedTarget.current === target || !active) return;
    const node = [...(scroll.current?.querySelectorAll<HTMLElement>("[data-concern-message]") ?? [])].find((item) => item.dataset.concernMessage === target.messageId);
    node?.scrollIntoView({ block: "center" }); node?.focus({ preventScroll: true });
    if (node) focusedTarget.current = target;
    // Only selection completion should move focus; message updates preserve the user's place.
  }, [jumping, target, active]);

  useViewedConcernMessages({ root: scroll, active: active && reading && !jumping && !jumpError && !!detail.data && !detail.isError,
    messageVersion: `${version}:${readRetry}`, onViewed: (seq) => { void commands.markRead(seq).then((result) => { if (isCurrent() && result) setReadError(!result.ok); }); } });
  if (denied) return <ConcernFeedback>Concern unavailable</ConcernFeedback>;
  if (detail.isLoading || thread.isLoading) return <ConcernChatSkeleton />;
  if ((detail.isError && !detail.data) || !detail.data) return <ConcernFeedback retry={() => void detail.refetch()}>Could not load concern</ConcernFeedback>;
  if (thread.isError && !thread.data) return <ConcernFeedback retry={() => void thread.refetch()}>Could not load messages</ConcernFeedback>;
  const settled = detail.data.status === "settled";
  const participants = detail.data.participants.filter((participant) => !participant.suspended);
  const all = [...messages, ...outgoing.filter((entry) => !messages.some((message) => message.id === entry.message.id)).map((entry) => entry.message)];
  // Deleted messages are hidden; the message before them reads up to their seq so they never stay unread.
  const shown = all.filter((message) => message.deletedAt === null);
  const readSeq = (message: ConcernMessage) => { let seq = message.seq; for (const next of all.slice(all.indexOf(message) + 1)) { if (next.deletedAt === null) break; seq = next.seq; } return seq; };
  const reply = messages.find((message) => message.id === replyId) ?? null;
  const editing = messages.find((message) => message.id === editId && message.deletedAt === null) ?? null;
  // A form opened for one state closes itself once someone else changes it.
  const decision = deciding === (settled ? "reopen" : "settle") && detail.data.canManage && !detail.isError ? deciding : null;
  // Formal concerns only (`canManage` is false for the Staff room and private chats), and only while ongoing.
  const manageRecords = detail.data.canManage && !settled && !detail.isError;
  const copy = () => { void navigator.clipboard.writeText(concernId).then(() => { if (isCurrent()) setCopied(true); }, () => { if (isCurrent()) setCopied(false); }); };
  return <div className="flex min-h-0 flex-1 flex-col">
    {active && toolbar && createPortal(<>
      {!settled && live.status === "degraded" && <Badge variant="destructive" role="status">Disconnected</Badge>}
      {!settled && live.status === "degraded" && <Button size="sm" variant="ghost" onClick={() => { void syncConcernThread(client, scope, concernId); void detail.refetch(); live.reconnect(); }}>Reconnect</Button>}
      <ConcernIconButton label="People" icon={UserMultipleIcon} aria-pressed={section === "people"} className={section === "people" ? "bg-muted" : undefined} onClick={() => setSection(section === "people" ? "messages" : "people")} />
      <ConcernIconButton label={copied ? "Concern ID copied" : "Copy concern ID"} icon={Copy01Icon} onClick={copy} />
      {copied === false && <span role="alert" className="text-xs text-destructive">Could not copy</span>}
      {manageRecords && <ConcernIconButton label="Concern settings" icon={Settings02Icon} aria-pressed={section === "settings"} className={section === "settings" ? "bg-muted" : undefined} onClick={() => setSection(section === "settings" ? "messages" : "settings")} />}
      {detail.data.canManage && !detail.isError && !decision && <Button size="sm" variant="outline" onClick={() => { setDeciding(settled ? "reopen" : "settle"); setSection("messages"); }}>{settled ? "Reopen" : "Settle"}</Button>}
    </>, toolbar)}
    {live.typers.length > 0 && !settled && <p role="status" className="shrink-0 border-b px-4 py-1 text-xs text-muted-foreground">Typing activity</p>}
    {reading && !detail.isError && !detail.data.direct && <ConcernRecordStrip scope={scope} concernId={concernId} active={active} />}
    {settled && detail.data.outcome && <div className="shrink-0 border-b bg-muted/40 px-4 py-3"><h3 className="mb-1 text-xs font-medium">Outcome</h3><p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-sm" dir="auto">{detail.data.outcome}</p>
      {detail.data.settledAt && <p className="mt-1 text-xs text-muted-foreground" dir="auto">{detail.data.settledByName ?? "Staff"} · <time dateTime={detail.data.settledAt}>{new Date(detail.data.settledAt).toLocaleString()}</time></p>}</div>}
    {detail.isError && detail.data && <ConcernFeedback retry={() => void detail.refetch()}>Could not refresh concern</ConcernFeedback>}
    {jumpError && <div role="alert" className="px-4 py-2 text-sm"><p>{jumpError}</p><Button size="sm" variant="outline" onClick={() => setJumpRetry((value) => value + 1)}>Retry jump</Button></div>}
    {jumping && <p role="status" className="px-4 py-2 text-sm">Opening message…</p>}
    {section === "people" && <ConcernPeople scope={scope} detail={detail.data} lifecycle={lifecycle} />}
    {section === "settings" && manageRecords && <ConcernRecordSettings scope={scope} concernId={concernId} lifecycle={lifecycle} messages={messages} onDone={() => setSection("messages")} />}
    <div ref={scroll} hidden={!reading} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2" aria-label="Messages" tabIndex={0} onScroll={(event) => { const element = event.currentTarget; pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48; previous.current.height = element.scrollHeight; }}>
      <div className="flex min-h-full flex-col justify-end pb-4">
      {thread.data?.hasMore && <div className="p-2 text-center"><Button size="sm" variant="ghost" disabled={thread.loadingOlder || jumping} onClick={() => void thread.loadOlder()}>{thread.loadingOlder ? "Loading…" : "Load older messages"}</Button></div>}
      {!!thread.olderError && <ConcernFeedback retry={() => void thread.loadOlder()}>Could not load older messages</ConcernFeedback>}
      {!shown.length && !thread.isLoading && !thread.data?.hasMore && <ConcernEmptyChat name={concernName(detail.data, scope.userId)}
        people={participants.filter((participant) => participant.userId !== scope.userId).map((participant) => ({ ...participant, avatarUrl: avatars.data?.[participant.avatarPath ?? ""] }))} />}
      {shown.map((message, index) => { const pending = outgoing.find((entry) => entry.message.id === message.id);
        return <ConcernMessageItem key={message.id} message={message} replyAttachments={messages.find((item) => item.id === message.replyTo?.id)?.attachments} first={!sameRun(shown[index - 1], message)} readSeq={readSeq(message)} academyId={scope.academyId} userId={scope.userId} settled={settled || detail.isError} commands={commands} onReply={(item) => { setReplyId(item.id); }} onEdit={(item) => setEditId(item.id)} editing={message.id === editing?.id} participants={participants}
          receipts={pending ? [] : participants.filter((participant) => participant.lastReadSeq >= message.seq && participant.lastReadSeq <= readSeq(message) && participant.userId !== scope.userId && participant.userId !== message.authorId)} avatarUrls={avatars.data ?? {}}
          outgoing={pending && { failure: pending.failure, onRetry: () => void deliver(pending), files: pending.files, onDiscard: () => discard(pending) }} />; })}
      </div>
    </div>
    {readError && reading && <div role="alert" className="flex items-center gap-2 px-4 text-xs"><span>Could not update read receipt</span><Button size="sm" variant="ghost" onClick={() => setReadRetry((value) => value + 1)}>Retry receipt</Button></div>}
    {decision && <ConcernLifecycleForm key={decision} mode={decision} detail={detail.data} lifecycle={lifecycle} onClose={() => setDeciding(null)} />}
    {reading && !decision && !settled && !detail.isError && <ConcernComposer scope={scope} concernId={concernId} active={active && !target} userId={scope.userId} participants={participants} avatarUrls={avatars.data} reply={reply} onReplyChange={(message) => setReplyId(message?.id ?? null)} onTyping={setTyping}
      editing={editing} onEditingChange={(message) => setEditId(message?.id ?? null)} onSave={(message, input) => commands.edit(message.id, input)}
      onSend={(payload, preview) => {
        pinned.current = true;
        void deliver({ payload, failure: null, files: preview.files, message: outgoingMessage(payload, preview, concernId, scope.userId, participants.find((participant) => participant.userId === scope.userId)?.name ?? null) });
        requestAnimationFrame(() => scroll.current?.scrollTo({ top: scroll.current.scrollHeight }));
      }} />}
  </div>;
}

/** Consecutive messages from one author form a run with one name and avatar, until an hour passes. */
function sameRun(previous: ConcernMessage | undefined, next: ConcernMessage | undefined) {
  return !!previous && !!next && previous.authorId === next.authorId && Date.parse(next.createdAt) - Date.parse(previous.createdAt) < 60 * 60_000;
}

type Outgoing = { payload: ConcernSendPayload; message: ConcernMessage; failure: ConcernFailure | null; files: ConcernUpload[] };
/** The local stand-in shown while a message is on its way; the server's copy replaces it by id. */
export function outgoingMessage(payload: ConcernSendPayload, preview: { reply: ConcernMessage | null; records?: ConcernLink[] }, concernId: string, userId: string, name: string | null): ConcernMessage {
  const reply = preview.reply;
  return {
    id: payload.messageId, concernId, seq: -1, revision: 0, authorId: userId, authorName: name, body: payload.body, mentions: payload.mentions,
    createdAt: new Date().toISOString(), editedAt: null, deletedAt: null, reactions: [], attachments: [], records: preview.records ?? [],
    replyTo: reply && { id: reply.id, seq: reply.seq, authorId: reply.authorId, authorName: reply.authorName, body: reply.body, deleted: !!reply.deletedAt, media: concernMediaSummary(reply.attachments, reply.records) },
  };
}
