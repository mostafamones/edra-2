import { InputGroup } from "@/components/ui/input-group";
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
export function ConcernComposer({ active, onSend, userId, participants, avatarUrls, reply, onReplyChange, onTyping, editing, onEditingChange, onSave }: {
  /** Visible: focus the text box so typing can start at once. */
  active: boolean;
  onSend: (payload: ConcernSendPayload, preview: { reply: ConcernMessage | null; files: ConcernUpload[] }) => void;
  userId: string; participants: ConcernParticipant[]; avatarUrls?: Record<string, string>;
  reply: ConcernMessage | null; onReplyChange: (message: ConcernMessage | null) => void; onTyping: (typing: boolean) => void;
  /** The own message open for editing here; the unsent draft comes back once it closes. */
  editing: ConcernMessage | null; onEditingChange: (message: ConcernMessage | null) => void;
  onSave: (message: ConcernMessage, input: { body: string | null; mentions: string[] }) => Promise<{ ok: true } | { ok: false; message: string }>;
}) {
  const [body, setBody] = useState("");
  const [mentions, setMentions] = useState<MentionChoice[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!problem) return;
    const timer = setTimeout(() => setProblem(null), 4000);
    return () => clearTimeout(timer);
  }, [problem]);
  const [saving, setSaving] = useState(false);
  // Opening a message swaps its text in; closing it brings the unsent draft back. Revisions of the open message keep what was typed.
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ body: string; mentions: MentionChoice[] } | null>(null);
  if ((editing?.id ?? null) !== openId) {
    setOpenId(editing?.id ?? null); setProblem(null);
    if (editing) {
      if (!draft) setDraft({ body, mentions });
      setBody(editing.body ?? ""); setMentions(participants.filter((participant) => editing.mentions.includes(participant.userId)));
    } else if (draft) { setBody(draft.body); setMentions(draft.mentions); setDraft(null); }
  }
  const [recording, setRecording] = useState(false);
  const [dragging, setDragging] = useState(false);
  // Files stay on this device until the message is sent.
  const [staged, setStaged] = useState<ConcernUpload[]>([]);
  const input = useRef<HTMLElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const sendable = editing ? !saving && (body.trim().length > 0 || editing.attachments.length > 0) : body.trim().length > 0 || staged.length > 0;
  const full = staged.length >= CONCERN_LIMITS.attachmentsPerMessage;
  const add = (files: Parameters<typeof stageUploads>[0]) => {
    const result = stageUploads(files, staged.length);
    if ("error" in result) setProblem(result.error); else { setProblem(null); setStaged((current) => [...current, ...result.items]); }
  };
  const files = (list: FileList) => [...list].map((file) => ({ blob: file, name: file.name, kind: "file" as const }));
  const header = editing ? <div className="w-full px-2 pt-2"><div className="flex items-center gap-2 rounded-lg border-s-2 border-primary bg-foreground/5 py-1.5 ps-2.5 pe-1 text-xs">
    <span className="min-w-0 flex-1 font-medium">Editing message</span>
    <ConcernIconButton label="Cancel edit" icon={Cancel01Icon} className="size-6" disabled={saving} onClick={() => onEditingChange(null)} />
  </div></div> : (reply || (!recording && staged.length > 0)) && <div className="w-full space-y-2 px-2 pt-2">
    {reply && <div className="flex items-center gap-2 rounded-lg border-s-2 border-primary bg-foreground/5 py-1.5 ps-2.5 pe-1 text-xs">
      <div className="min-w-0 flex-1"><span className="font-medium" dir="auto">Replying to {reply.authorId === userId ? "yourself" : reply.authorName ?? "Staff"}</span>
        <p className="text-muted-foreground"><QuotedText deleted={!!reply.deletedAt} body={reply.body} media={concernMediaSummary(reply.attachments)} attachments={reply.attachments} people={participants} /></p></div>
      <ConcernIconButton label="Cancel reply" icon={Cancel01Icon} className="size-6" onClick={() => onReplyChange(null)} />
    </div>}
    {!recording && <ConcernLocalFiles compact label="Attachments to send" files={staged} onRemove={(file) => { releasePreviews([file]); setStaged((current) => current.filter((item) => item !== file)); setProblem(null); }} />}
  </div>;
  return <form className="shrink-0 space-y-1.5 px-3 pt-2 pb-3" onSubmit={(event) => {
    event.preventDefault();
    if (recording || !sendable) return;
    if (editing) {
      const message = editing;
      setSaving(true);
      void onSave(message, { body: body.trim() ? body : null, mentions: body.trim() ? mentionIds(body, mentions) : [] }).then((result) => {
        setSaving(false);
        if (result.ok) onEditingChange(null); else setProblem(result.message);
      });
      return;
    }
    onSend({ messageId: newUuid(), body: body.trim() ? body : null, mentions: body.trim() ? mentionIds(body, mentions) : [],
      replyToId: reply?.id ?? null, attachmentIds: staged.map((item) => item.id) },
    { reply, files: staged });
    setBody(""); setMentions([]); setProblem(null); onReplyChange(null); setStaged([]); onTyping(false); input.current?.focus();
  }}
  onPaste={(event) => { if (!recording && event.clipboardData.files.length) { event.preventDefault(); add(files(event.clipboardData.files)); } }}
  onDragOver={(event) => { if (recording || !event.dataTransfer.types.includes("Files")) return; event.preventDefault(); setDragging(true); }}
  onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
  onDrop={(event) => { if (recording || !event.dataTransfer.files.length) return; event.preventDefault(); setDragging(false); add(files(event.dataTransfer.files)); }}>
    <input ref={picker} type="file" multiple hidden tabIndex={-1} aria-hidden="true" onChange={(event) => {
      const picked = event.currentTarget.files;
      if (picked?.length) add(files(picked));
      event.currentTarget.value = "";
    }} />
    {recording ? <>{header}<InputGroup className="h-auto min-w-0 rounded-xl">
      <ConcernRecorder onError={message => { setProblem(message); setRecording(false); }} onClose={() => setRecording(false)} onSend={voice => {
        const result = stageUploads([{ ...voice, kind: "voice" }], 0);
        if ("error" in result) { setProblem(result.error); return false; }
        onSend({ messageId: newUuid(), body: null, mentions: [], replyToId: reply?.id ?? null, attachmentIds: result.items.map(item => item.id) }, { reply, files: result.items });
        setProblem(null); onReplyChange(null); onTyping(false);
        return true;
      }} />
    </InputGroup>{problem && <p role="alert" className="px-2 text-xs text-destructive">{problem}</p>}</> : <ConcernMessageInput id="concern-message" label="Message" autoFocus={active} inputRef={input} value={body} participants={participants} avatarUrls={avatarUrls} header={header} error={problem}
      className={dragging ? "border-dashed border-primary bg-primary/5 has-[[data-slot=input-group-control]:focus-visible]:bg-primary/5" : undefined}
      onChange={(text) => { if (text !== body) setProblem(null); setBody(text); if (!editing) onTyping(text.trim().length > 0); }}
      onMention={(participant) => setMentions((current) => [...current.filter((entry) => entry.userId !== participant.userId), participant])}
      onBlur={() => onTyping(false)}>
      {!editing && <ConcernIconButton label="Attach files" icon={Attachment01Icon} disabled={full} onClick={() => picker.current?.click()} />}
      {!editing && <ConcernIconButton label="Record voice note" icon={Mic01Icon} aria-pressed={recording} className="aria-pressed:bg-accent aria-pressed:text-foreground" onClick={() => { setProblem(null); onTyping(false); setRecording(true); }} />}
      <ConcernIconButton label={editing ? "Save edit" : "Send message"} icon={ArrowUp02Icon} type="submit" variant={sendable ? "default" : "ghost"} className="rounded-md" disabled={!sendable} />
    </ConcernMessageInput>}
  </form>;
}
