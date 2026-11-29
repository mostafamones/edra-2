import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import type { ArgChoice, ArgValues, CommandArg, StructuredCommand } from "@/lib/commands";
import { phoneSchema } from "@/lib/phone";
import type { AcademyEntry } from "@/modules/academies";
import { useAcademyScope } from "@/modules/auth";
import { groupDependencyQueryKey, groupListQueryKey, loadGroups, loadStructure, structureQueryKey } from "@/modules/groups";
import { createStudentRecord, setStudentRecordsGroup } from "./actions";
import { canChangeStudentGroups, canCreateStudentRecord } from "./permissions";
import { studentsRootKey } from "./queries";
import type { StudentIndex } from "./search-index";
import type { StudentRecordField } from "./types";
import { isGroupCompatible, PARTICIPATION_LABELS, PARTICIPATION_TYPES, studentNameSchema, toDomesticPhone } from "./validation";

const NO_GROUP = "none";
const FIELD_ARGS: Record<StudentRecordField, string> = {
  fullName: "name", studentPhone: "phone", parentPhone: "parent", levelId: "level", trackId: "track", primaryGroupId: "group", participationType: "type",
};

function phoneArg(name: string, label: string): CommandArg {
  return {
    name, label, kind: "phone",
    parse: raw => { const result = phoneSchema.safeParse(raw); return result.success ? { value: result.data } : { error: result.error.issues[0]?.message ?? "Enter a valid Egyptian mobile number" }; },
    display: toDomesticPhone,
  };
}

/**
 * Student commands for the search menu, gated by the role matrix (the server checks again).
 * Structure and groups use the student form's query keys, so both share one cached copy.
 */
export function useStudentCommands(academy: AcademyEntry | null, index: StudentIndex, enabled: boolean): StructuredCommand[] {
  const academyId = academy?.id ?? "";
  const queryClient = useQueryClient();
  const isCurrentAcademy = useAcademyScope();
  const ready = enabled && Boolean(academy);
  const structure = useQuery({ queryKey: structureQueryKey(academyId), queryFn: () => loadStructure(academyId), enabled: ready });
  const groups = useQuery({ queryKey: groupListQueryKey(academyId, false), queryFn: () => loadGroups(academyId), enabled: ready });

  return useMemo(() => {
    if (!academy) return [];
    const levels = structure.data?.levels, tracks = structure.data?.tracks, levelNames = structure.data?.levelNames ?? {};
    const activeGroups = groups.data?.groups.filter(group => !group.archived_at);
    const trackName = (id: string | null) => tracks?.find(track => track.id === id)?.name;
    const groupChoices = (levelId: string, trackId: string): ArgChoice[] | undefined => activeGroups && [
      { value: NO_GROUP, label: "No group" },
      ...activeGroups.filter(group => isGroupCompatible(group, levelId, trackId))
        .map(group => ({ value: group.id, label: group.name, detail: trackName(group.track_id) ?? "All tracks" })),
    ];
    const levelTracks = (values: ArgValues) => tracks?.filter(track => track.level_id === values.level) ?? [];
    async function refresh(targetAcademyId: string) {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studentsRootKey(targetAcademyId) }),
        queryClient.invalidateQueries({ queryKey: groupDependencyQueryKey(targetAcademyId) }),
      ]);
    }
    const commands: StructuredCommand[] = [];

    if (canCreateStudentRecord(academy.role)) commands.push({
      id: "student-create", name: "student create", title: "Add student", keywords: "new create student enroll register", submitLabel: "Add student",
      args: [
        { name: "name", label: "Name", kind: "text", parse: raw => { const result = studentNameSchema.safeParse(raw); return result.success ? { value: result.data } : { error: result.error.issues[0]?.message ?? "Enter the student’s name." }; } },
        phoneArg("phone", "Student phone"),
        phoneArg("parent", "Parent phone"),
        { name: "level", label: "Level", kind: "choice", choices: () => levels?.map(level => ({ value: level.level_id, label: levelNames[level.level_id] ?? level.level_id })) },
        { name: "track", label: "Track", kind: "choice", hidden: values => !values.level || !tracks || levelTracks(values).length === 0,
          choices: values => tracks && levelTracks(values).map(track => ({ value: track.id, label: track.name })) },
        { name: "group", label: "Group", kind: "choice", required: false, hidden: values => !values.level,
          choices: values => groupChoices(values.level, values.track ?? "") },
        { name: "type", label: "Type", kind: "choice", choices: () => PARTICIPATION_TYPES.map(type => ({ value: type, label: PARTICIPATION_LABELS[type] })) },
      ],
      run: async values => {
        const targetAcademyId = academy.id, academicYearId = groups.data?.year?.id;
        if (!academicYearId) return { ok: false, message: "Open an academic year for this academy to add students." };
        const result = await createStudentRecord({
          academyId: targetAcademyId, academicYearId, fullName: values.name, studentPhone: values.phone, parentPhone: values.parent,
          levelId: values.level, trackId: values.track ?? null, primaryGroupId: values.group && values.group !== NO_GROUP ? values.group : null,
          participationType: values.type,
        }).catch(() => ({ ok: false as const, message: "Could not save the student. Check your connection and try again.", fieldErrors: undefined }));
        if (!result.ok) {
          const fieldErrors = Object.fromEntries(Object.entries(result.fieldErrors ?? {}).map(([field, message]) => [FIELD_ARGS[field as StudentRecordField] ?? field, message as string]));
          return { ok: false, message: result.message, fieldErrors };
        }
        await refresh(targetAcademyId);
        if (!isCurrentAcademy(targetAcademyId)) return { ok: false, message: "The academy changed." };
        return { ok: true, message: `${values.name} was added.`, href: `/${academy.slug}/students?record=${result.data.id}` };
      },
    });

    if (canChangeStudentGroups(academy.role)) {
      const student = (values: ArgValues) => index.rows.find(row => row.id === values.student);
      commands.push({
        id: "student-group", name: "student group", title: "Change a student’s group", keywords: "move student group assign unassign", submitLabel: "Change group",
        args: [
          { name: "student", label: "Student", kind: "choice",
            choices: () => index.rows.filter(row => !row.archived).map(row => ({ value: row.id, label: row.name, detail: row.placement || toDomesticPhone(row.phone), keywords: `${toDomesticPhone(row.phone)} ${row.phone}` })) },
          { name: "group", label: "Group", kind: "choice", hidden: values => !values.student,
            choices: values => { const row = student(values); return row ? groupChoices(row.levelId, row.trackId ?? "")?.map(choice => choice.value === NO_GROUP ? { ...choice, label: "Unassigned" } : choice) : undefined; } },
        ],
        run: async values => {
          const row = student(values), targetAcademyId = academy.id;
          if (!row || !index.academicYearId) return { ok: false, message: "This student is no longer available." };
          const groupId = values.group === NO_GROUP ? null : values.group;
          const result = await setStudentRecordsGroup({ academyId: targetAcademyId, academicYearId: index.academicYearId }, [{ id: row.id, version: row.version }], groupId)
            .catch(() => ({ ok: false as const, message: "Could not change the group. Check your connection and try again." }));
          // A stale version means the cached index is behind; refreshing it lets the next attempt use the current one.
          await refresh(targetAcademyId);
          if (!result.ok) return { ok: false, message: result.message };
          const name = activeGroups?.find(group => group.id === groupId)?.name;
          return { ok: true, message: name ? `${row.name} moved to ${name}.` : `${row.name} is now unassigned.`, href: `/${academy.slug}/students?record=${row.id}` };
        },
      });
    }
    return commands;
  }, [academy, structure.data, groups.data, index, queryClient, isCurrentAcademy]);
}
