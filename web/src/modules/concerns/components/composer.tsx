import { newUuid } from "@/lib/uuid";
import { useEffect, useRef, useState } from "react";
import { ArrowUp02Icon, Attachment01Icon, Cancel01Icon, Mic01Icon } from "@hugeicons/core-free-icons";
import type { useConcernCommands } from "../commands";
import { CONCERN_LIMITS } from "../contracts";
import { concernMediaSummary } from "../media";
import { QuotedText } from "./quote";
import { type ConcernMessage, type ConcernParticipant } from "../validation";
import { ConcernIconButton } from "./icon-button";
import { ConcernMessageInput, mentionIds, type MentionChoice } from "./mentions";
import { ConcernRecorder } from "./recorder";
import { ConcernLocalFiles } from "./local";
import { releasePreviews, stageUploads, type ConcernUpload } from "./uploads";

export type ConcernSendPayload = Parameters<ReturnType<typeof useConcernCommands>["send"]>[0];
/** Hands each message to the conversation at once (it shows, uploads its files and delivers it) and clears for the next one. */
export function ConcernComposer({ onSend, userId, participants, avatarUrls, reply, onReplyChange, onTyping }: {
  onSend: (payload: ConcernSendPayload, preview: { reply: ConcernMessage | null; files: ConcernUpload[] }) => void;
  userId: string; participants: ConcernParticipant[]; avatarUrls?: Record<string, string>;
  reply: ConcernMessage | null; onReplyChange: (message: ConcernMessage | null) => void; onTyping: (typing: boolean) => void;
}) {
  const [body, setBody] = useState("");
  const [mentions, setMentions] = useState<MentionChoice[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!problem) return;
    const timer = setTimeout(() => setProblem(null), 4000);
    return () => clearTimeout(timer);
  }, [problem]);
  const [recording, setRecording] = useState(false);
  const [dragging, setDragging] = useState(false);
  // Files stay on this device until the message is sent.
  const [staged, setStaged] = useState<ConcernUpload[]>([]);
  const input = useRef<HTMLElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const sendable = body.trim().length > 0 || staged.length > 0;
  const full = staged.length >= CONCERN_LIMITS.attachmentsPerMessage;
  const add = (files: Parameters<typeof stageUploads>[0]) => {
    const result = stageUploads(files, staged.length);
    if ("error" in result) setProblem(result.error); else { setProblem(null); setStaged((current) => [...current, ...result.items]); }
  };
  const files = (list: FileList) => [...list].map((file) => ({ blob: file, name: file.name, kind: "file" as const }));
  const header = (reply || staged.length > 0 || recording) && <div className="w-full space-y-2 px-2 pt-2">
    {reply && <div className="flex items-center gap-2 rounded-lg border-s-2 border-primary bg-foreground/5 py-1.5 ps-2.5 pe-1 text-xs">
      <div className="min-w-0 flex-1"><span className="font-medium" dir="auto">Replying to {reply.authorId === userId ? "yourself" : reply.authorName ?? "Staff"}</span>
        <p className="text-muted-foreground"><QuotedText deleted={!!reply.deletedAt} body={reply.body} media={concernMediaSummary(reply.attachments)} attachments={reply.attachments} /></p></div>
      <ConcernIconButton label="Cancel reply" icon={Cancel01Icon} className="size-6" onClick={() => onReplyChange(null)} />
    </div>}
    <ConcernLocalFiles compact label="Attachments to send" files={staged} onRemove={(file) => { releasePreviews([file]); setStaged((current) => current.filter((item) => item !== file)); setProblem(null); }} />
    {recording && <ConcernRecorder onError={(message) => { setProblem(message); setRecording(false); }} onClose={() => setRecording(false)} onAttach={(voice) => add([{ ...voice, kind: "voice" }])} />}
  </div>;
  return <form className="shrink-0 space-y-1.5 px-3 pt-2 pb-3" onSubmit={(event) => {
    event.preventDefault();
    if (!sendable) return;
    onSend({ messageId: newUuid(), body: body.trim() ? body : null, mentions: body.trim() ? mentionIds(body, mentions) : [],
      replyToId: reply?.id ?? null, attachmentIds: staged.map((item) => item.id) },
    { reply, files: staged });
    setBody(""); setMentions([]); setProblem(null); onReplyChange(null); setStaged([]); onTyping(false); input.current?.focus();
  }}
  onPaste={(event) => { if (event.clipboardData.files.length) { event.preventDefault(); add(files(event.clipboardData.files)); } }}
  onDragOver={(event) => { if (!event.dataTransfer.types.includes("Files")) return; event.preventDefault(); setDragging(true); }}
  onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
  onDrop={(event) => { if (!event.dataTransfer.files.length) return; event.preventDefault(); setDragging(false); add(files(event.dataTransfer.files)); }}>
    <input ref={picker} type="file" multiple hidden tabIndex={-1} aria-hidden="true" onChange={(event) => {
      const picked = event.currentTarget.files;
      if (picked?.length) add(files(picked));
      event.currentTarget.value = "";
    }} />
    <ConcernMessageInput id="concern-message" label="Message" inputRef={input} value={body} participants={participants} avatarUrls={avatarUrls} header={header} error={problem}
      className={dragging ? "border-dashed border-primary bg-primary/5 has-[[data-slot=input-group-control]:focus-visible]:bg-primary/5" : undefined}
      onChange={(text) => { setProblem(null); setBody(text); onTyping(text.trim().length > 0); }}
      onMention={(participant) => setMentions((current) => [...current.filter((entry) => entry.userId !== participant.userId), participant])}
      onBlur={() => onTyping(false)}>
      <ConcernIconButton label="Attach files" icon={Attachment01Icon} disabled={full} onClick={() => picker.current?.click()} />
      <ConcernIconButton label="Record voice note" icon={Mic01Icon} aria-pressed={recording} className="aria-pressed:bg-accent aria-pressed:text-foreground" disabled={full} onClick={() => { setProblem(null); setRecording((value) => !value); }} />
      <ConcernIconButton label="Send message" icon={ArrowUp02Icon} type="submit" variant={sendable ? "default" : "ghost"} className="rounded-full" disabled={!sendable} />
    </ConcernMessageInput>
  </form>;
}
