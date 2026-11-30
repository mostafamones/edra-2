import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import type { ArgValues, StructuredCommand } from "@/lib/commands";
import { isAcademyManager, type AcademyEntry } from "@/modules/academies";
import { createGroup } from "./actions";
import { groupsRootKey, loadStructure, structureQueryKey } from "./queries";

const ALL_TRACKS = "all";

/** Group commands for the search menu; managers only, as on the groups board (the server checks again). */
export function useGroupCommands(academy: AcademyEntry | null, enabled: boolean): StructuredCommand[] {
  const academyId = academy?.id ?? "";
  const queryClient = useQueryClient();
  const allowed = !!academy && isAcademyManager(academy.role);
  const structure = useQuery({ queryKey: structureQueryKey(academyId), queryFn: () => loadStructure(academyId), enabled: enabled && allowed });

  return useMemo(() => {
    if (!academy || !allowed) return [];
    const levels = structure.data?.levels, tracks = structure.data?.tracks, levelNames = structure.data?.levelNames ?? {};
    const levelTracks = (values: ArgValues) => tracks?.filter(track => track.level_id === values.level) ?? [];
    return [{
      id: "group-create", name: "create group", title: "Create group", keywords: "new group class", submitLabel: "Create group",
      args: [
        { name: "name", label: "Name", kind: "text", parse: raw => raw.trim().length >= 2 ? { value: raw.trim().slice(0, 100) } : { error: "Use at least 2 characters." } },
        { name: "level", label: "Level", kind: "choice", choices: () => levels?.map(level => ({ value: level.level_id, label: levelNames[level.level_id] ?? level.level_id })) },
        { name: "track", label: "Track", kind: "choice", required: false, hidden: values => !values.level || !tracks || levelTracks(values).length === 0,
          choices: values => tracks && [{ value: ALL_TRACKS, label: "All tracks" }, ...levelTracks(values).map(track => ({ value: track.id, label: track.name }))] },
      ],
      run: async values => {
        const targetAcademyId = academy.id;
        const result = await createGroup({ academyId: targetAcademyId, name: values.name, levelId: values.level, trackId: values.track && values.track !== ALL_TRACKS ? values.track : null, capacity: null, notes: null })
          .catch(() => ({ ok: false as const, message: "Could not save the group. Please try again." }));
        if (!result.ok) return { ok: false, message: result.message };
        await queryClient.invalidateQueries({ queryKey: groupsRootKey(targetAcademyId) });
        return { ok: true, message: `${values.name} was created.`, href: `/${academy.slug}/students?groups=open` };
      },
    } satisfies StructuredCommand];
  }, [academy, allowed, structure.data, queryClient]);
}
