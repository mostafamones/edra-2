import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowReloadHorizontalIcon } from "@hugeicons/core-free-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ACADEMY_TIME_ZONE } from "@/lib/academy-time";

import { invalidateStudentProgress } from "@/modules/students/contract";
import { fetchReplacementCandidates, fetchReplacements, replacementsQueryKey, saveReplacement } from "../replacements";
import type { AttendanceSheet } from "../types";

const DATE = new Intl.DateTimeFormat("en-GB", { timeZone: ACADEMY_TIME_ZONE, weekday: "short", day: "numeric", month: "short" });

/** Recoveries recorded from this session, and the explicit command to record one. */
export function ReplacementSection({ sheet }: { sheet: AttendanceSheet }) {
  const { session } = sheet;
  const key = replacementsQueryKey(session.academyId, session.id);
  const list = useQuery({
    queryKey: key,
    queryFn: async () => { const result = await fetchReplacements(session.academyId, session.id); if (!result.ok) throw new Error(result.message); return result.data; },
  });
  const [open, setOpen] = useState(false);
  // Only students finalized as attending here can recover material; drafts never qualify.
  const attendees = sheet.entries.filter(entry => !entry.archived && (entry.publishedStatus === "present" || entry.publishedStatus === "late"));
  const canRecord = sheet.permittedActions.edit && !session.archivedAt && attendees.length > 0;
  if (!canRecord && !list.data?.length) return null;
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="flex items-center border-b py-4">
        <CardTitle><h2 className="text-lg font-bold tracking-tight">Replacements</h2></CardTitle>
        {canRecord && (
          <CardAction>
            <Button variant="outline" onClick={() => setOpen(true)}>
              <HugeiconsIcon icon={ArrowReloadHorizontalIcon} strokeWidth={1.5} data-icon="inline-start" aria-hidden="true" />Record replacement
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <div className="px-4 py-3">
        {list.isPending && <Skeleton className="h-10 w-full" />}
        {list.isError && (
          <div role="alert" className="flex items-center gap-3 text-sm text-destructive">
            {list.error.message}<Button variant="outline" size="sm" onClick={() => void list.refetch()}>Retry</Button>
          </div>
        )}
        {list.data && (list.data.length ? (
          <ul className="divide-y">
            {list.data.map(item => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p dir="auto" className="text-sm font-medium">{item.studentName}</p>
                  <p className="text-xs text-muted-foreground">
                    <span dir="auto">{item.originalTitle}</span> · {DATE.format(new Date(item.originalStartedAt))} · {item.lessons.map(lesson => lesson.title).join(", ")}
                  </p>
                </div>
                <Badge variant={item.counted ? "secondary" : "outline"}>{item.counted ? "Recovered" : "Not counted"}</Badge>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No replacements recorded</p>)}
      </div>
      {open && <RecordDialog sheet={sheet} attendees={attendees} onClose={() => setOpen(false)} />}
    </Card>
  );
}

function RecordDialog({ sheet, attendees, onClose }: { sheet: AttendanceSheet; attendees: AttendanceSheet["entries"]; onClose: () => void }) {
  const { session } = sheet;
  const client = useQueryClient();
  const [recordId, setRecordId] = useState("");
  const [originalId, setOriginalId] = useState("");
  const [lessonIds, setLessonIds] = useState<string[]>([]);
  // One retry key per intended replacement, kept across retries of the same request.
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const candidates = useQuery({
    queryKey: ["attendance", session.academyId, "replacement-candidates", session.id, recordId],
    queryFn: async () => { const result = await fetchReplacementCandidates(session.academyId, session.id, recordId); if (!result.ok) throw new Error(result.message); return result.data; },
    enabled: Boolean(recordId),
    staleTime: 0,
  });
  const usable = candidates.data?.filter(item => item.lessons.length > 0) ?? [];
  const chosen = usable.find(item => item.sessionId === originalId);
  const save = useMutation({
    mutationFn: async () => {
      const result = await saveReplacement({ academyId: session.academyId, sessionId: session.id, recordId, originalSessionId: originalId, lessonIds, key: requestKey });
      if (!result.ok) throw new Error(result.message);
    },
    onSuccess: () => {
      toast.success("Replacement recorded");
      void client.invalidateQueries({ queryKey: replacementsQueryKey(session.academyId, session.id) });
      void invalidateStudentProgress(client, session.academyId, [recordId]);
      onClose();
    },
    onError: error => toast.error(error.message),
  });
  const reset = (next: () => void) => { next(); setRequestKey(crypto.randomUUID()); };

  return (
    <Dialog open onOpenChange={value => { if (!value && !save.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Record replacement</DialogTitle></DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="grid gap-2">
            <Label htmlFor="replacement-student">Student</Label>
            <Select value={recordId} onValueChange={value => reset(() => { setRecordId(value); setOriginalId(""); setLessonIds([]); })}>
              <SelectTrigger id="replacement-student" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{attendees.map(entry => <SelectItem key={entry.annualStudentRecordId} value={entry.annualStudentRecordId}>{entry.fullName}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {recordId && candidates.isPending && <Skeleton className="h-16 w-full" />}
          {candidates.isError && <p role="alert" className="text-sm text-destructive">{candidates.error.message}</p>}
          {candidates.data && (usable.length ? (
            <div className="grid gap-2">
              <Label id="replacement-absence">Missed session</Label>
              <RadioGroup aria-labelledby="replacement-absence" value={originalId}
                onValueChange={value => reset(() => { setOriginalId(value); setLessonIds(usable.find(item => item.sessionId === value)?.lessons.map(lesson => lesson.id) ?? []); })}>
                {usable.map(item => (
                  <Label key={item.sessionId} className="flex items-center gap-3 font-normal">
                    <RadioGroupItem value={item.sessionId} />
                    <span dir="auto">{item.title}</span><span className="text-muted-foreground">{DATE.format(new Date(item.startedAt))}</span>
                  </Label>
                ))}
              </RadioGroup>
            </div>
          ) : <p role="status" className="text-sm text-muted-foreground">No finalized absences this session can recover</p>)}
          {chosen && (
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Material covered</legend>
              {chosen.lessons.map(lesson => (
                <Label key={lesson.id} className="flex items-center gap-3 font-normal">
                  <Checkbox
                    checked={lessonIds.includes(lesson.id)}
                    onCheckedChange={checked => reset(() => setLessonIds(current => checked ? [...current, lesson.id] : current.filter(id => id !== lesson.id)))}
                  />
                  <span dir="auto">{lesson.title}</span>
                </Label>
              ))}
            </fieldset>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={!chosen || !lessonIds.length || save.isPending}>{save.isPending ? "Recording…" : "Record"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
