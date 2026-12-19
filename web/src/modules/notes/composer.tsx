import { Fragment, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Attachment01Icon, Cancel01Icon, PencilEdit02Icon, ViewIcon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { cardVariant } from "@/components/shared/card-variant";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { RecordCard } from "@/components/shared/records/card";
import { addRecord, recordKey, type RecordLink } from "@/components/shared/records/model";
import { AcademyRecordPicker } from "@/modules/announcements";
import { formatAcademyDateTime } from "@/lib/academy-time";
import { newUuid } from "@/lib/uuid";
import { createNote, noteStudents } from "./actions";
import { linkKind, type NoteStudent, type NoteTarget } from "./model";
import { StudentIdentity, StudentPicker } from "./student";
import { SharedAttachment } from "./attachments";

export function NoteComposer({ target, academyId, userId, close }: {
  target: NoteTarget; academyId: string; userId: string; close: () => void;
}) {
  const session = "session" in target ? target.session : undefined;
  const studentId = "studentId" in target ? target.studentId : undefined;
  const initial = "record" in target ? target.record : undefined;
  const client = useQueryClient();
  const lookup = useQuery({
    queryKey: ["note-student", userId, academyId, studentId], enabled: Boolean(studentId),
    queryFn: () => noteStudents({ data: { academyId, id: studentId, search: "", offset: 0 } }),
  });
  const text = useRef<HTMLTextAreaElement>(null);
  const [picked, setPicked] = useState<NoteStudent>();
  const subject = studentId ? lookup.data?.[0] : picked;
  const [id] = useState(newUuid);
  const [body, setBody] = useState("");
  const [records, setRecords] = useState<RecordLink[]>(initial ? [initial] : []);
  const [student, setStudent] = useState(false);
  const [parent, setParent] = useState(false);
  const [preview, setPreview] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = body.trim() || student || parent || picked || records.length !== Number(!!initial)
    || (initial && records[0]?.id !== initial.id);
  const picking = !session && !studentId && !picked && !preview;
  const ready = Boolean((subject || session) && body.trim() && !busy);
  async function save() {
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      const failure = await createNote({ data: { academyId, id, note: {
        body: body.trim(), studentId: subject?.id ?? null, sessionId: session?.id ?? null, student, parent,
        records: records.map(r => ({ kind: linkKind.parse(r.kind), id: r.id })),
      } } });
      if (failure) { setError(failure); return; }
      void client.invalidateQueries({ queryKey: ["academic-notes"] });
      toast.success(student || parent ? "Note saved and shared" : "Note saved");
      close();
    } catch { setError("Couldn’t save the note. Try again."); }
    finally { setBusy(false); }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) { if (dirty) setDiscard(true); else close(); } }}>
    <DialogContent aria-describedby={undefined} showCloseButton={false}
      onOpenAutoFocus={event => {
        if ((studentId || session) && text.current) { event.preventDefault(); text.current.focus(); }
      }}
      className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
      <DialogHeader className="shrink-0 flex-row items-center justify-between gap-2 ps-5 pe-3 pt-4 pb-2">
        <DialogTitle className="text-start text-lg leading-snug">{session ? "New session note" : preview ? "Preview" : "New note"}</DialogTitle>
        <div className="flex items-center gap-1">
          {session ? <Badge variant="secondary">Staff only</Badge> :
            <Button variant="ghost" size="sm" disabled={!ready} onClick={() => setPreview(!preview)}>
              <HugeiconsIcon icon={preview ? PencilEdit02Icon : ViewIcon} strokeWidth={1.5} aria-hidden="true" />{preview ? "Edit" : "Preview"}
            </Button>}
          <DialogClose asChild><Button variant="ghost" size="icon-sm" aria-label="Close" disabled={busy}>
            <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" />
          </Button></DialogClose>
        </div>
      </DialogHeader>
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5 pt-2 pb-4 *:shrink-0" inert={busy}>
        <Card className={`gap-3 rounded-xl ${picking ? "pt-1.5" : "pt-4"} ${picking && !records.length ? "pb-1.5" : "pb-4"} ${cardVariant("border")}`}>
          <div className={picking ? "px-1.5" : "px-4"}>
            {session ? <div><h3 dir="auto" className="font-heading text-lg font-semibold">{session.title}</h3>
              <p className="text-muted-foreground">{formatAcademyDateTime(session.startedAt)}</p></div>
              : studentId && !subject ? lookup.isPending ? <Skeleton className="h-20" /> :
                <div role="alert">{lookup.isError ? "Couldn’t load student." : "This student is unavailable in the open year."}
                  <Button size="sm" variant="ghost" onClick={() => void lookup.refetch()}>Retry</Button></div>
              : (studentId || preview) && subject ? <StudentIdentity student={subject} />
              : <StudentPicker academyId={academyId} userId={userId} selected={picked} onChange={value => { setPicked(value); setStudent(false); setParent(false); }} />}
          </div>
          {records.map(record => <Fragment key={recordKey(record)}>
            <Separator />
            <div className="px-4">
              {preview ? <SharedAttachment record={record} inline />
                : <RecordCard record={record} variant="inline" academyId={academyId} className="rounded-none border-0 bg-transparent p-0"
                  onRemove={() => setRecords(records.filter(r => r !== record))} />}
            </div>
          </Fragment>)}
        </Card>
        {preview ? <p dir="auto" className="px-1 text-lg leading-relaxed whitespace-pre-wrap wrap-anywhere">{body.trim()}</p>
          : <Textarea ref={text} aria-label="Note" placeholder="Note" dir="auto" value={body} className="min-h-28 resize-y" maxLength={5000} onChange={event => setBody(event.target.value)} />}
        {!session && !preview && <div className="mt-1 flex flex-wrap items-center gap-4">
          <span className="text-muted-foreground">Share with</span>
          <label className="flex items-center gap-2 font-medium"><Checkbox checked={student} onCheckedChange={v => setStudent(v === true)} />Student</label>
          <label className="flex items-center gap-2 font-medium"><Checkbox checked={parent} onCheckedChange={v => setParent(v === true)} />Parent</label>
        </div>}
      </div>
      {error && <p role="alert" className="px-5 pb-2 text-destructive">{error}</p>}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-5 py-3">
        {!preview && <AcademyRecordPicker userId={userId} academyId={academyId} chosen={records}
          exclude={r => !linkKind.safeParse(r.kind).success || (r.kind === "session" && r.id === session?.id)}
          onPick={r => setRecords(addRecord(records, r, 10))}>
          <Button variant="ghost" className="-ms-2 text-muted-foreground" disabled={busy || records.length >= 10}>
            <HugeiconsIcon icon={Attachment01Icon} strokeWidth={1.5} aria-hidden="true" />Attach record
          </Button>
        </AcademyRecordPicker>}
        <Button className="ms-auto" disabled={!ready} onClick={() => void save()}>{busy ? "Saving…" : student || parent ? "Save and share" : "Save note"}</Button>
      </div>
      <AlertDialog open={discard} onOpenChange={setDiscard}>
        <AlertDialogContent aria-describedby={undefined}>
          <AlertDialogHeader><AlertDialogTitle>Discard this note?</AlertDialogTitle></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Keep editing</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={close}>Discard</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DialogContent>
  </Dialog>;
}
