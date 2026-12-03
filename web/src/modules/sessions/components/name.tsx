import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { IconPencil } from "@/components/shared/icons";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AcademyEntry } from "@/modules/academies";
import { canEditSchedule, loadSchedules, nameOccurrence, scheduleListQueryKey, schedulesRootKey, type OccurrenceName } from "@/modules/schedules";
import { academyDate } from "./format";

type SessionRef = { scheduleId: string; startedAt: string; scheduleTitle: string };

/** The Calendar's name for a schedule's occurrence on a Cairo day, if staff named it. */
export function occurrenceName(names: OccurrenceName[] | undefined, scheduleId: string, day: string) {
  return names?.find((item) => item.schedule_id === scheduleId && item.occurs_on === day)?.name;
}

/** A session's occurrence name (schedule + Cairo start date), falling back to its schedule title. */
export function occurrenceTitle(names: OccurrenceName[] | undefined, session: SessionRef) {
  return occurrenceName(names, session.scheduleId, academyDate(session.startedAt)) ?? session.scheduleTitle;
}

/** Shares the Calendar's cached schedule list; returns the year's occurrence names. */
export function useOccurrenceNames(academyId: string) {
  return useQuery({ queryKey: scheduleListQueryKey(academyId), queryFn: () => loadSchedules(academyId) }).data?.names;
}

/** The schedule title, shown small beside a session that carries its own name. */
export function ScheduleHint({ title, name }: { title: string; name: string | undefined }) {
  return !name || name === title ? null : <span dir="auto" className="min-w-0 shrink-[2] truncate text-xs font-normal text-muted-foreground">{title}</span>;
}

/** Shares the Calendar's cached schedule list, so a rename in either place shows in both. */
export function useSessionName(academy: AcademyEntry, session: SessionRef | undefined) {
  const query = useQuery({ queryKey: scheduleListQueryKey(academy.id), queryFn: () => loadSchedules(academy.id) });
  if (!session) return { title: undefined, canName: false };
  // Same rule as the Calendar: only active schedules of the open year, managers for any, instructors for one-offs.
  const schedule = query.data?.schedules.find((item) => item.id === session.scheduleId);
  return { title: occurrenceTitle(query.data?.names, session), canName: !!schedule && canEditSchedule(academy.role, schedule) };
}

/** Session heading; hover shows a rename button, double-click renames inline. Enter or blur saves, Escape cancels, empty clears. */
export function SessionName({ academy, session }: { academy: AcademyEntry; session: SessionRef }) {
  const { title, canName } = useSessionName(academy, session);
  const [editing, setEditing] = useState(false);

  const hint = <ScheduleHint title={session.scheduleTitle} name={title!} />;
  if (!canName) return <div className="flex min-w-0 items-baseline gap-2"><h1 className="text-2xl font-bold tracking-tight">{title}</h1>{hint}</div>;
  if (editing) return <NameInput academyId={academy.id} session={session} saved={title === session.scheduleTitle ? "" : title!} onDone={() => setEditing(false)} />;
  return (
    <div className="group flex min-w-0 items-baseline gap-2">
      <h1 className="text-2xl font-bold tracking-tight" onDoubleClick={() => setEditing(true)}>{title}</h1>
      {hint}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label="Rename session" onClick={() => setEditing(true)}
            className="text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100">
            <IconPencil />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Rename</TooltipContent>
      </Tooltip>
    </div>
  );
}

/** Inline rename field: Enter or blur saves, Escape cancels, empty clears. `className` sets its type size. */
export function NameInput({ academyId, session, saved, onDone, className = "text-2xl font-bold tracking-tight md:text-2xl" }: { academyId: string; session: SessionRef; saved: string; onDone: () => void; className?: string }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState(saved || session.scheduleTitle);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const cancelled = useRef(false);

  async function save() {
    if (cancelled.current || saving) return;
    // Clearing the field, or typing the schedule title back, removes the custom name.
    const name = value.trim() === session.scheduleTitle ? "" : value.trim();
    if (name === saved) { onDone(); return; }
    setSaving(true); setError("");
    try {
      const result = await nameOccurrence({ academyId, scheduleId: session.scheduleId, occursOn: academyDate(session.startedAt), name });
      if (!result.ok) { setError(result.message); return; }
      await queryClient.invalidateQueries({ queryKey: schedulesRootKey(academyId) });
      onDone();
    } catch {
      setError("Could not save the name. Check your connection and try again.");
    } finally { setSaving(false); }
  }

  return (
    <div className="flex flex-col gap-1">
      <Input variant="line" autoFocus aria-label="Session name" aria-invalid={!!error || undefined} maxLength={120}
        value={value} placeholder={session.scheduleTitle} disabled={saving}
        className={`-mx-1 h-auto ${className}`}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") { event.stopPropagation(); cancelled.current = true; onDone(); }
        }} />
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
    </div>
  );
}
