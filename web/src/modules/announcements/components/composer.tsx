import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, Attachment01Icon, Cancel01Icon, Clock01Icon, ViewIcon } from "@hugeicons/core-free-icons";

import { DateInput } from "@/components/shared/app-input";
import { RecordCard } from "@/components/shared/records/card";
import { addRecord, recordKey, type RecordLink } from "@/components/shared/records/model";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { academyDateTime, academyInstant } from "@/lib/academy-time";
import type { AcademyEntry } from "@/modules/academies";
import { useAccountProfile } from "@/modules/account/browser";
import { TimeSelect } from "@/modules/schedules";

import { correctAnnouncement, fetchAudienceCounts, saveAnnouncement } from "../actions";
import { announcementKeys } from "../queries";
import {
  ANNOUNCEMENT_BODY_MAX, ANNOUNCEMENT_RECORD_KINDS, ANNOUNCEMENT_RECORDS_MAX, ANNOUNCEMENT_TITLE_MAX, PUBLISH_ON_KINDS, type AnnouncementRecordRef,
  type AudienceCounts, type Delivery, type Mode, type PublishOn, type StaffAnnouncement, type StaffContext, type Target,
} from "../validation";
import { AudiencePicker } from "./audience";
import { AnnouncementNoteView } from "./note";
import { AnnouncementRecordPicker } from "./record-picker";

/** Prefilled context from a session or schedule occurrence: that record and its audience. */
export type ComposerPrefill = { targets: Target[]; records: RecordLink[] };

const attachable = (record: RecordLink): record is RecordLink & { kind: AnnouncementRecordRef["kind"] } =>
  (ANNOUNCEMENT_RECORD_KINDS as readonly string[]).includes(record.kind);
/** A lesson or assessment students cannot see yet can hold the announcement until it is released. */
const holdable = (record: RecordLink): record is RecordLink & { kind: PublishOn["kind"] } =>
  Boolean(record.pending) && (PUBLISH_ON_KINDS as readonly string[]).includes(record.kind);
type Action = "draft" | "schedule" | "publish";

/** Recipient counts as one line: "32 students · 32 parent reports" or "12 staff". */
export function countsLabel(counts: AudienceCounts, mode: Mode) {
  if (mode === "staff") return `${counts.staff} staff`;
  return [counts.students && `${counts.students} ${counts.students === 1 ? "student" : "students"}`,
    counts.parents && `${counts.parents} parent ${counts.parents === 1 ? "report" : "reports"}`].filter(Boolean).join(" · ") || "No recipients";
}
/** Above this many recipients, or academy- and staff-wide, publishing asks for confirmation. */
const BROAD = 100;

/**
 * The one announcement composer: new drafts, editing drafts and schedules, and correcting a published announcement
 * (title and body only; the audience stays fixed). Recipient counts are a server preview of the current audience.
 */
export function AnnouncementComposer({ academy, userId, context, editing, prefill, correcting, onClose, onSaved }: {
  academy: AcademyEntry; userId: string; context: StaffContext;
  editing?: StaffAnnouncement | null; prefill?: ComposerPrefill | null; correcting?: boolean;
  onClose: () => void; onSaved: (announcement: StaffAnnouncement) => void;
}) {
  const createId = useRef(crypto.randomUUID());
  const account = useAccountProfile();
  const [delivery, setDelivery] = useState<Delivery>(editing?.delivery ?? "both");
  const [targets, setTargets] = useState<Target[]>(editing
    ? editing.targets.map((target) => ({ kind: target.kind, id: target.id, label: target.label }))
    : prefill?.targets ?? []);
  const [title, setTitle] = useState(editing?.title ?? "");
  const [body, setBody] = useState(editing?.body ?? "");
  const [records, setRecords] = useState<RecordLink[]>(editing?.records ?? prefill?.records ?? []);
  const [holdOn, setHoldOn] = useState<PublishOn | null>(editing?.publishOn ?? null);
  const initialSchedule = editing?.scheduledFor ? academyDateTime(editing.scheduledFor) : null;
  const [scheduling, setScheduling] = useState(Boolean(initialSchedule));
  const [date, setDate] = useState(initialSchedule?.date ?? "");
  const [time, setTime] = useState(initialSchedule?.time ?? "");
  const [preview, setPreview] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Action | "correct" | null>(null);
  const [confirming, setConfirming] = useState<Action | null>(null);

  // Staff is chosen in the audience picker like any other audience and is exclusive there.
  const mode: Mode = targets.some((target) => target.kind === "staff") ? "staff" : "students";
  const audienceTargets = mode === "staff" ? [{ kind: "staff" as const, id: null }] : targets;
  const audienceKey = JSON.stringify([mode, delivery, audienceTargets.map((target) => [target.kind, target.id ?? null])]);
  const counts = useQuery({
    queryKey: announcementKeys.counts(userId, academy.id, audienceKey),
    queryFn: async () => {
      const result = await fetchAudienceCounts({ academyId: academy.id, audience: { mode, delivery: mode === "staff" ? null : delivery, targets: audienceTargets } });
      if (!result.ok) throw new Error(result.message);
      return result.data;
    },
    enabled: !correcting && audienceTargets.length > 0, retry: false, staleTime: 15_000,
  });
  const total = counts.data ? counts.data.students + counts.data.parents + counts.data.staff : 0;
  // Only a lesson or assessment still attached, in a student announcement, can hold it.
  const publishOn = mode === "students" && holdOn && records.some((record) => recordKey(record) === recordKey(holdOn)) ? holdOn : null;
  const recordRefs = records.filter(attachable).map(({ kind, id }) => ({ kind, id }));
  const removeRecord = (record: RecordLink) => {
    setRecords((current) => current.filter((item) => recordKey(item) !== recordKey(record)));
    if (holdOn && recordKey(holdOn) === recordKey(record)) setHoldOn(null);
  };
  const broad = mode === "staff" || targets.some((target) => target.kind === "academy") || total > BROAD;

  const noteView = useMemo(() => ({
    academy: { name: academy.name, slug: academy.slug, icon: academy.icon, bannerArtwork: academy.bannerArtwork ?? null, bannerColor: academy.bannerColor ?? null },
    context: null, author: { name: editing?.author.name ?? account.name ?? "You", avatarPath: null, avatarUrl: account.avatarUrl }, publishedAt: new Date().toISOString(), editedAt: null,
    title: title.trim() || "Title", body: body.trim() || "Message",
    records: records.filter(attachable).flatMap((record) => record.label ? [{ kind: record.kind, id: record.id, label: record.label }] : []),
  }), [academy, editing, account.name, account.avatarUrl, title, body, records]);

  function validate(action: Action | "correct") {
    const next: Record<string, string> = {};
    if (!title.trim()) next.title = "Enter a title.";
    if (!body.trim()) next.body = "Enter a message.";
    if (action !== "correct" && targets.length === 0) next.audience = "Choose an audience.";
    if (action === "schedule") {
      const at = date && time ? academyInstant(date, time) : null;
      if (!at) next.schedule = "Choose a date and time.";
      else if (Date.parse(at) < Date.now() + 60_000) next.schedule = "Choose a time in the future.";
    }
    if ((action === "publish" || action === "schedule" || publishOn) && counts.data && total === 0) next.audience = "This audience has no recipients.";
    if (Object.keys(next).length) setPreview(false);
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit(action: Action) {
    if (pending || !validate(action)) return;
    if ((action === "publish" || action === "schedule") && broad && confirming !== action) { setConfirming(action); return; }
    setConfirming(null);
    setPending(action);
    try {
      const result = await saveAnnouncement({
        academyId: academy.id, id: editing?.id ?? createId.current, expectedVersion: editing?.version ?? null, action,
        scheduledFor: action === "schedule" ? academyInstant(date, time) : null,
        input: { title: title.trim(), body, mode, delivery: mode === "staff" ? null : delivery, targets: audienceTargets, records: recordRefs, publishOn },
      });
      if (!result.ok) { toast.error(result.message); return; }
      toast.success(action === "publish" ? "Announcement published" : action === "schedule" ? "Announcement scheduled"
        : publishOn ? "Draft saved. It publishes when its record does." : "Draft saved");
      onSaved(result.data);
    } catch {
      toast.error("Couldn’t reach Edra. Check your connection and try again.");
    } finally { setPending(null); }
  }

  async function correct() {
    if (pending || !editing || !validate("correct")) return;
    setPending("correct");
    try {
      const result = await correctAnnouncement({ academyId: academy.id, id: editing.id, expectedVersion: editing.version, title: title.trim(), body });
      if (!result.ok) { toast.error(result.message); return; }
      toast.success("Announcement corrected");
      onSaved(result.data);
    } catch {
      toast.error("Couldn’t reach Edra. Check your connection and try again.");
    } finally { setPending(null); }
  }

  const busy = pending !== null;
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent aria-describedby={undefined} showCloseButton={false} className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="shrink-0 flex-row items-center justify-between gap-2 ps-5 pe-3 pt-4 pb-2">
          <DialogTitle className="text-start text-lg leading-snug">{correcting ? "Correct announcement" : editing ? "Edit announcement" : "New announcement"}</DialogTitle>
          <div className="flex shrink-0 items-center gap-1">
            <Button type="button" variant={preview ? "secondary" : "ghost"} size="sm" aria-label="Preview" aria-pressed={preview} onClick={() => setPreview(!preview)}>
              <HugeiconsIcon icon={ViewIcon} strokeWidth={1.5} aria-hidden="true" />
              <span className="hidden sm:inline">Preview</span>
            </Button>
            <DialogClose asChild>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" disabled={busy}><HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" /></Button>
            </DialogClose>
          </div>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-5 pt-2 pb-5">
          {preview ? <AnnouncementNoteView note={noteView} /> : (
            <div className="flex flex-col gap-4">
              {!correcting && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-2">
                    <span className="text-sm font-medium">Audience</span>
                    {mode === "students" && (
                      <Select value={delivery} onValueChange={(value) => { setDelivery(value as Delivery); setErrors((current) => ({ ...current, audience: "" })); }} disabled={busy}>
                        <SelectTrigger size="sm" aria-label="Send to" className="gap-1.5 border-0 bg-transparent text-muted-foreground hover:bg-muted"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="both">Students and parents</SelectItem>
                          <SelectItem value="students">Students only</SelectItem>
                          <SelectItem value="parents">Parents only</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                  <AudiencePicker academyId={academy.id} userId={userId} value={targets} manager={context.manager} disabled={busy}
                    invalid={Boolean(errors.audience)} onChange={(next) => { setTargets(next); setErrors((current) => ({ ...current, audience: "" })); }} />
                  {errors.audience ? <p role="alert" className="text-sm text-destructive">{errors.audience}</p>
                    : counts.isError && <p role="alert" className="text-sm text-destructive">{counts.error.message} <Button type="button" size="xs" variant="ghost" onClick={() => void counts.refetch()}>Retry</Button></p>}
                </div>
              )}
              <div className="rounded-lg bg-muted/60 px-3.5 focus-within:ring-1 focus-within:ring-ring/50">
                <Input dir="auto" aria-label="Title" placeholder="Title" value={title} maxLength={ANNOUNCEMENT_TITLE_MAX} disabled={busy} aria-invalid={Boolean(errors.title)}
                  onChange={(event) => { setTitle(event.target.value); setErrors((current) => ({ ...current, title: "" })); }}
                  className="h-12 border-0 bg-transparent px-0 font-semibold focus-visible:bg-transparent md:text-base" />
                {errors.title && <p role="alert" className="pb-2 text-sm text-destructive">{errors.title}</p>}
                <Textarea dir="auto" aria-label="Message" placeholder="Message" value={body} maxLength={ANNOUNCEMENT_BODY_MAX} disabled={busy} aria-invalid={Boolean(errors.body)}
                  onChange={(event) => { setBody(event.target.value); setErrors((current) => ({ ...current, body: "" })); }}
                  className="min-h-44 resize-none rounded-none border-0 border-t border-border bg-transparent px-0 py-3 leading-relaxed focus-visible:bg-transparent" />
                {errors.body && <p role="alert" className="pb-3 text-sm text-destructive">{errors.body}</p>}
                {!correcting && records.length > 0 && (
                  <ul aria-label="Attached records" className="flex flex-col gap-1.5 pb-3">
                    {records.map((record) => {
                      const holds = publishOn !== null && recordKey(publishOn) === recordKey(record);
                      return (
                        <li key={recordKey(record)} className="min-w-0">
                          <RecordCard academyId={academy.id} record={record} variant="inline" className="bg-transparent p-2.5" onRemove={() => removeRecord(record)}
                            accessory={mode === "students" && holdable(record) ? (
                              <Select value={holds ? "publish" : "now"} disabled={busy}
                                onValueChange={(value) => { if (value === "publish") setHoldOn({ kind: record.kind, id: record.id }); else if (holds) setHoldOn(null); }}>
                                <SelectTrigger size="sm" aria-label={`When to publish, ${record.label ?? "record"}`} className="shrink-0 gap-1.5 border-0 bg-transparent text-muted-foreground hover:bg-muted"><SelectValue /></SelectTrigger>
                                <SelectContent align="end">
                                  <SelectItem value="now">Now</SelectItem>
                                  <SelectItem value="publish">On publish</SelectItem>
                                </SelectContent>
                              </Select>
                            ) : undefined} />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}
          {scheduling && !correcting && !publishOn && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <DateInput aria-label="Publish date" value={date || null} containerClassName="min-w-36 flex-1" disabled={busy}
                onSelect={(value) => setDate(value ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}` : "")} />
              <div className="min-w-36 flex-1"><TimeSelect id="announcement-time" aria-label="Publish time" value={time} onChange={setTime} disabled={busy} invalid={Boolean(errors.schedule)} /></div>
              {errors.schedule && <p role="alert" className="w-full text-sm text-destructive">{errors.schedule}</p>}
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t px-5 py-3 max-[360px]:gap-1">
          {correcting ? (
            <Button type="button" className="ms-auto" disabled={busy} onClick={() => void correct()}>{pending === "correct" ? "Saving…" : "Save correction"}</Button>
          ) : <>
            <div className="me-auto flex items-center gap-1">
              {records.length < ANNOUNCEMENT_RECORDS_MAX && (
                <Tooltip delayDuration={500}>
                  <AnnouncementRecordPicker userId={userId} academyId={academy.id} chosen={records}
                    onPick={(record) => setRecords((current) => addRecord(current, record, ANNOUNCEMENT_RECORDS_MAX))}>
                    <TooltipTrigger asChild>
                      <Button type="button" variant="ghost" size="icon" className="text-muted-foreground" aria-label="Attach record"
                        disabled={busy}>
                        <HugeiconsIcon icon={Attachment01Icon} strokeWidth={1.5} aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                  </AnnouncementRecordPicker>
                  <TooltipContent>Attach record</TooltipContent>
                </Tooltip>
              )}
              {!publishOn && (
                <Button type="button" variant="ghost" className="text-muted-foreground" disabled={busy}
                  onClick={() => { setScheduling(!scheduling); setErrors((current) => ({ ...current, schedule: "" })); }}>
                  <HugeiconsIcon icon={scheduling ? ArrowLeft01Icon : Clock01Icon} strokeWidth={1.5} aria-hidden="true" className="max-[360px]:hidden" />{scheduling ? "Back" : "Schedule"}
                </Button>
              )}
            </div>
            {publishOn ? (
              <Button type="button" disabled={busy || (targets.length > 0 && !counts.data)} onClick={() => void submit("draft")}>{pending === "draft" ? "Saving…" : "Save draft"}</Button>
            ) : <>
              {!scheduling && <Button type="button" variant="secondary" disabled={busy} onClick={() => void submit("draft")}>{pending === "draft" ? "Saving…" : "Save draft"}</Button>}
              <Button type="button" disabled={busy || (targets.length > 0 && !counts.data)} onClick={() => void submit(scheduling ? "schedule" : "publish")}>
                {scheduling ? pending === "schedule" ? "Scheduling…" : "Schedule" : pending === "publish" ? "Publishing…" : "Publish"}
              </Button>
            </>}
          </>}
        </div>
      </DialogContent>
      <AlertDialog open={confirming !== null} onOpenChange={(open) => { if (!open) setConfirming(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirming === "schedule" ? "Schedule for" : "Publish to"} {counts.data ? countsLabel(counts.data, mode) : "this audience"}?</AlertDialogTitle>
            <AlertDialogDescription>{targets.some((target) => target.kind === "academy") ? "Entire academy" : mode === "staff" ? "All active staff" : `${targets.length} ${targets.length === 1 ? "selection" : "selections"}`}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirming) void submit(confirming); }}>{confirming === "schedule" ? "Schedule" : "Publish"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
