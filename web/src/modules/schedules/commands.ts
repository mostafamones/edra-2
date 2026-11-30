import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import type { ArgChoice, ArgValues, StructuredCommand } from "@/lib/commands";
import type { AcademyEntry } from "@/modules/academies";
import { groupListQueryKey, loadGroups, loadStructure, structureQueryKey } from "@/modules/groups";
import { createSchedule } from "./actions";
import { creatableKinds } from "./permissions";
import { schedulesRootKey } from "./queries";
import { academyToday, formatTime, parseTimeInput, WEEK_ORDER, weekdayName } from "./time";
import type { ScheduleKind } from "./validation";

const KIND_LABELS: Record<ScheduleKind, string> = { recurring: "Weekly", one_off: "One-off" };

/**
 * Typed dates: "today", "tomorrow", "2026-12-05", or day first "5/12" and "5/12/2026" (the academy's
 * current year when left out). Returns "YYYY-MM-DD", or null for anything else or an impossible date.
 */
export function parseDateInput(text: string, today: string) {
  const value = text.trim().toLowerCase();
  const shift = (days: number) => { const date = new Date(`${today}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); };
  if (value === "today") return today;
  if (value === "tomorrow") return shift(1);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value), dayFirst = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}))?$/.exec(value);
  const parts = iso ? [iso[1], iso[2], iso[3]] : dayFirst ? [dayFirst[3] ?? today.slice(0, 4), dayFirst[2], dayFirst[1]] : null;
  if (!parts) return null;
  const [year, month, day] = parts;
  const date = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  // Date.parse accepts 2026-02-30 by rolling over, so the round trip catches impossible days.
  return new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date ? date : null;
}

const timeArg = (name: string, label: string, after?: string) => ({
  name, label, kind: "text" as const,
  parse: (raw: string, values: ArgValues) => {
    const time = parseTimeInput(raw);
    if (!time) return { error: "Enter a time such as 4, 4:30 or 16:30." };
    if (after && values[after] && time <= values[after]) return { error: "End time must be after the start time." };
    return { value: time };
  },
  display: formatTime,
});

/** Creating a schedule from the search menu: one audience, and weekly days or a single date, at one time. */
export function useScheduleCommands(academy: AcademyEntry | null, enabled: boolean): StructuredCommand[] {
  const academyId = academy?.id ?? "";
  const queryClient = useQueryClient();
  const ready = enabled && !!academy;
  const structure = useQuery({ queryKey: structureQueryKey(academyId), queryFn: () => loadStructure(academyId), enabled: ready });
  const groups = useQuery({ queryKey: groupListQueryKey(academyId, false), queryFn: () => loadGroups(academyId), enabled: ready });

  return useMemo(() => {
    if (!academy) return [];
    const kinds = creatableKinds(academy.role);
    const kindOf = (values: ArgValues) => (values.kind ?? (kinds.length === 1 ? kinds[0] : undefined)) as ScheduleKind | undefined;
    const levelNames = structure.data?.levelNames ?? {};
    const audiences = (): ArgChoice[] | undefined => structure.data && groups.data && [
      ...groups.data.groups.filter(group => !group.archived_at).map(group => ({ value: `group:${group.id}`, label: group.name, detail: "Group" })),
      ...structure.data.levels.flatMap(level => [
        { value: `level:${level.level_id}`, label: levelNames[level.level_id] ?? level.level_id, detail: "Level" },
        ...structure.data.tracks.filter(track => track.level_id === level.level_id)
          .map(track => ({ value: `track:${level.level_id}:${track.id}`, label: `${levelNames[level.level_id] ?? level.level_id} · ${track.name}`, detail: "Track" })),
      ]),
    ];

    return [{
      id: "schedule-create", name: "create schedule", title: "Create schedule", keywords: "new schedule timetable class weekly one-off", submitLabel: "Create schedule",
      args: [
        { name: "name", label: "Name", kind: "text", parse: raw => raw.trim().length < 2 ? { error: "Enter a name of at least 2 characters." } : raw.trim().length > 100 ? { error: "Keep the name to 100 characters or fewer." } : { value: raw.trim() } },
        { name: "kind", label: "Kind", kind: "choice", hidden: () => kinds.length < 2, choices: () => kinds.map(kind => ({ value: kind, label: KIND_LABELS[kind] })) },
        { name: "for", label: "For", kind: "choice", choices: audiences },
        { name: "days", label: "Days", kind: "choice", multiple: true, hidden: values => kindOf(values) !== "recurring",
          choices: () => WEEK_ORDER.map(day => ({ value: String(day), label: weekdayName(day) })) },
        { name: "date", label: "Date", kind: "text", hidden: values => kindOf(values) !== "one_off",
          parse: raw => { const date = parseDateInput(raw, academyToday()); return date ? { value: date } : { error: "Enter a date such as 5/12, 2026-12-05 or tomorrow." }; } },
        timeArg("start", "Start time"),
        timeArg("end", "End time", "start"),
        { name: "location", label: "Location", kind: "text", required: false, parse: raw => raw.trim().length > 120 ? { error: "Keep the location to 120 characters or fewer." } : { value: raw.trim() } },
      ],
      run: async values => {
        const kind = kindOf(values);
        if (!kind) return { ok: false, message: "Choose a kind.", fieldErrors: { kind: "Choose a kind." } };
        const [audience, first, second] = values.for.split(":");
        const time = { startsAt: values.start, endsAt: values.end };
        const result = await createSchedule({
          academyId: academy.id, title: values.name, kind, mandatory: true, location: values.location || null,
          audience: audience === "track" ? "program" : audience,
          groupId: audience === "group" ? first : null, levelId: audience === "group" ? null : first, trackId: audience === "track" ? second : null,
          slots: kind === "recurring" ? values.days.split(",").map(day => ({ weekday: Number(day), ...time })) : [],
          sessions: kind === "one_off" ? [{ date: values.date, ...time }] : [],
        }).catch(() => ({ ok: false as const, message: "Could not save the schedule. Check your connection and try again." }));
        if (!result.ok) return { ok: false, message: result.message };
        await queryClient.invalidateQueries({ queryKey: schedulesRootKey(academy.id) });
        return { ok: true, message: `${values.name} was created.`, href: `/${academy.slug}/schedules` };
      },
    } satisfies StructuredCommand];
  }, [academy, structure.data, groups.data, queryClient]);
}
