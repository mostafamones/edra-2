import { useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";

import { DateInput } from "@/components/shared/app-input";
import { Segmented } from "@/components/shared/segmented";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { academyDateTime, academyInstant } from "@/lib/academy-time";
import type { AcademyEntry } from "@/modules/academies";
import { TimeSelect } from "@/modules/schedules";

import { correctAnnouncement, fetchAudienceCounts, saveAnnouncement } from "../actions";
import { announcementKeys } from "../queries";
import {
  ANNOUNCEMENT_BODY_MAX, ANNOUNCEMENT_TITLE_MAX, type AudienceCounts, type ClassInput, type Delivery, type LinkedClass, type Mode,
  type StaffAnnouncement, type StaffContext, type Target,
} from "../validation";
import { AudiencePicker } from "./audience";
import { ClassRow } from "./class-row";
import { AnnouncementNoteView } from "./note";

/** Prefilled context from a session or schedule occurrence: the linked class and its audience. */
export type ComposerPrefill = { targets: Target[]; class: ClassInput; linked: NonNullable<LinkedClass> };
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
  const [mode, setMode] = useState<Mode>(editing?.mode ?? "students");
  const [delivery, setDelivery] = useState<Delivery>(editing?.delivery ?? "both");
  const [targets, setTargets] = useState<Target[]>(editing
    ? editing.targets.map((target) => ({ kind: target.kind, id: target.id, label: target.label }))
    : prefill?.targets ?? []);
  const [title, setTitle] = useState(editing?.title ?? "");
  const [body, setBody] = useState(editing?.body ?? "");
  const [linked, setLinked] = useState<{ input: ClassInput; view: NonNullable<LinkedClass> } | null>(() => {
    if (prefill) return { input: prefill.class, view: prefill.linked };
    const current = editing?.class;
    if (!current) return null;
    const input: ClassInput = current.sessionId ? { sessionId: current.sessionId }
      : { scheduleId: current.scheduleId!, date: current.occursOn!, startsAt: academyDateTime(current.startsAt).time };
    return { input, view: current };
  });
  const initialSchedule = editing?.scheduledFor ? academyDateTime(editing.scheduledFor) : null;
  const [scheduling, setScheduling] = useState(Boolean(initialSchedule));
  const [date, setDate] = useState(initialSchedule?.date ?? "");
  const [time, setTime] = useState(initialSchedule?.time ?? "");
  const [preview, setPreview] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Action | "correct" | null>(null);
  const [confirming, setConfirming] = useState<Action | null>(null);

  const audienceTargets = mode === "staff" ? [{ kind: "staff" as const, id: null }] : targets;
  const audienceKey = JSON.stringify([mode, delivery, audienceTargets.map((target) => [target.kind, target.id ?? null])]);
  const counts = useQuery({
    queryKey: announcementKeys.counts(userId, academy.id, audienceKey),
    queryFn: async () => {
      const result = await fetchAudienceCounts({ academyId: academy.id, audience: { mode, delivery: mode === "staff" ? null : delivery, targets: audienceTargets } });
      if (!result.ok) throw new Error(result.message);
      return result.data;
    },
    enabled: !correcting && audienceTargets.length > 0, placeholderData: keepPreviousData, retry: false, staleTime: 15_000,
  });
  const total = counts.data ? counts.data.students + counts.data.parents + counts.data.staff : 0;
  const broad = mode === "staff" || targets.some((target) => target.kind === "academy") || total > BROAD;

  const noteView = useMemo(() => ({
    academy: { name: academy.name, slug: academy.slug, icon: academy.icon, bannerArtwork: academy.bannerArtwork ?? null, bannerColor: academy.bannerColor ?? null },
    context: null, author: { name: editing?.author.name ?? "You", avatarPath: null }, publishedAt: new Date().toISOString(), editedAt: null,
    title: title.trim() || "Title", body: body.trim() || "Message", class: linked?.view ?? null,
  }), [academy, editing, title, body, linked]);

  function validate(action: Action | "correct") {
    const next: Record<string, string> = {};
    if (!title.trim()) next.title = "Enter a title.";
    if (!body.trim()) next.body = "Enter a message.";
    if (action !== "correct" && mode === "students" && targets.length === 0) next.audience = "Choose an audience.";
    if (action === "schedule") {
      const at = date && time ? academyInstant(date, time) : null;
      if (!at) next.schedule = "Choose a date and time.";
      else if (Date.parse(at) < Date.now() + 60_000) next.schedule = "Choose a time in the future.";
    }
    if ((action === "publish" || action === "schedule") && counts.data && total === 0) next.audience = "This audience has no recipients.";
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
        input: { title: title.trim(), body, mode, delivery: mode === "staff" ? null : delivery, targets: audienceTargets, class: mode === "staff" ? null : linked?.input ?? null },
      });
      if (!result.ok) { toast.error(result.message); return; }
      toast.success(action === "publish" ? "Announcement published" : action === "schedule" ? "Announcement scheduled" : "Draft saved");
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
      <DialogContent className="flex max-h-[calc(100svh-2rem)] flex-col gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-6 py-4">
          <DialogTitle>{correcting ? "Correct announcement" : editing ? "Edit announcement" : "New announcement"}</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
          {preview ? <AnnouncementNoteView note={noteView} reactions={{ reactions: [], myReaction: null }} /> : <>
            {!correcting && (
              <>
                {context.manager && (
                  <Segmented label="Recipients" value={mode} onChange={setMode} disabled={busy}
                    options={[{ value: "students", label: "Students and parents" }, { value: "staff", label: "Staff" }]} />
                )}
                {mode === "students" && (
                  <Field data-invalid={errors.audience ? true : undefined}>
                    <FieldLabel>Audience</FieldLabel>
                    <AudiencePicker academyId={academy.id} userId={userId} value={targets} manager={context.manager} disabled={busy}
                      invalid={Boolean(errors.audience)} onChange={(next) => { setTargets(next); setErrors((current) => ({ ...current, audience: "" })); }} />
                    {errors.audience && <FieldError>{errors.audience}</FieldError>}
                  </Field>
                )}
                {mode === "students" && (
                  <Field>
                    <FieldLabel>Send to</FieldLabel>
                    <Segmented label="Send to" value={delivery} onChange={setDelivery} disabled={busy}
                      options={[{ value: "students", label: "Students" }, { value: "parents", label: "Parents" }, { value: "both", label: "Both" }]} />
                  </Field>
                )}
                <p role="status" aria-live="polite" className="text-sm tabular-nums">
                  {audienceTargets.length === 0 ? null
                    : counts.isError ? <span className="text-destructive">{counts.error.message}</span>
                    : counts.data ? <span className={total === 0 ? "text-destructive" : "text-muted-foreground"}>{countsLabel(counts.data, mode)}</span>
                    : <span className="text-muted-foreground">Counting…</span>}
                </p>
              </>
            )}
            <Field data-invalid={errors.title ? true : undefined}>
              <FieldLabel htmlFor="announcement-title">Title</FieldLabel>
              <Input id="announcement-title" dir="auto" value={title} maxLength={ANNOUNCEMENT_TITLE_MAX} disabled={busy} aria-invalid={errors.title ? true : undefined}
                onChange={(event) => setTitle(event.target.value)} />
              {errors.title && <FieldError>{errors.title}</FieldError>}
            </Field>
            <Field data-invalid={errors.body ? true : undefined}>
              <FieldLabel htmlFor="announcement-body">Message</FieldLabel>
              <Textarea id="announcement-body" dir="auto" rows={7} value={body} maxLength={ANNOUNCEMENT_BODY_MAX} disabled={busy} aria-invalid={errors.body ? true : undefined}
                onChange={(event) => setBody(event.target.value)} className="min-h-36" />
              {errors.body && <FieldError>{errors.body}</FieldError>}
            </Field>
            {!correcting && mode === "students" && linked && (
              <Field>
                <FieldLabel>Class</FieldLabel>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1"><ClassRow linked={linked.view} /></div>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove class" disabled={busy} onClick={() => setLinked(null)}>
                    <HugeiconsIcon icon={Cancel01Icon} strokeWidth={1.5} aria-hidden="true" />
                  </Button>
                </div>
              </Field>
            )}
            {!correcting && scheduling && (
              <Field data-invalid={errors.schedule ? true : undefined}>
                <FieldLabel>Publish on</FieldLabel>
                <div className="flex flex-wrap items-center gap-2">
                  <DateInput aria-label="Date" value={date || null} containerClassName="w-44" disabled={busy}
                    onSelect={(value) => setDate(value ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}` : "")} />
                  <TimeSelect id="announcement-time" aria-label="Time" value={time} onChange={setTime} disabled={busy} invalid={Boolean(errors.schedule)} />
                  <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { setScheduling(false); setErrors((current) => ({ ...current, schedule: "" })); }}>Don’t schedule</Button>
                </div>
                {errors.schedule && <FieldError>{errors.schedule}</FieldError>}
              </Field>
            )}
          </>}
        </div>
        <DialogFooter className="flex-row flex-wrap items-center justify-between gap-2 border-t px-6 py-3.5 sm:justify-between">
          <Button type="button" variant="ghost" onClick={() => setPreview((value) => !value)} aria-pressed={preview}>{preview ? "Edit" : "Preview"}</Button>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
            {correcting ? (
              <Button type="button" disabled={busy} onClick={() => void correct()}>{pending === "correct" ? "Saving…" : "Save correction"}</Button>
            ) : <>
              <Button type="button" variant="outline" disabled={busy} onClick={() => void submit("draft")}>{pending === "draft" ? "Saving…" : "Save draft"}</Button>
              {scheduling
                ? <Button type="button" disabled={busy} onClick={() => void submit("schedule")}>{pending === "schedule" ? "Scheduling…" : "Schedule"}</Button>
                : <>
                  <Button type="button" variant="outline" disabled={busy} onClick={() => { setScheduling(true); setPreview(false); }}>Schedule</Button>
                  <Button type="button" disabled={busy} onClick={() => void submit("publish")}>{pending === "publish" ? "Publishing…" : "Publish now"}</Button>
                </>}
            </>}
          </div>
        </DialogFooter>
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
