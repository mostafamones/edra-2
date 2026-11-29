import { useMemo } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import type { ArgValues, StructuredCommand } from "@/lib/commands";
import { isAcademyManager, type AcademyEntry } from "@/modules/academies";
import { groupListQueryKey, loadGroups, loadStructure, structureQueryKey } from "@/modules/groups";
import { studentsRootKey } from "../records/queries";
import { generateStudentCodes, previewStudentCodeGeneration } from "./actions";
import { fetchStudentCodeSettings, studentCodeQueryKeys } from "./queries";
import { newRequestKey } from "./request-key";
import { DEFAULT_GENERATION_OPTIONS, type GenerationMode, type GenerationPreview } from "./types";

/** "all", "levels:<id>" or "groups:<id>" → the generation scope. */
function scopeOf(value: string): { mode: GenerationMode; ids: string[] } {
  const [mode, id] = value.split(":");
  return mode === "levels" || mode === "groups" ? { mode, ids: [id] } : { mode: "all", ids: [] };
}
const previewKey = (academyId: string, version: number, value: string) => ["student-codes", academyId, "generation", "menu", version, value] as const;

/** Why a reviewed summary can't be generated, or null when it can. */
function blocker(preview: GenerationPreview, levelNames: Record<string, string>) {
  if (preview.missing === 0) return "Every student here already has a code.";
  if (preview.missingFormat.length) return `Set a code format for ${preview.missingFormat.map(entry => levelNames[entry.levelId] ?? entry.levelId).join(", ")} first.`;
  if (preview.patterns.some(pattern => pattern.available < pattern.missing)) return "A code format has run out of numbers. Widen it in the codes settings.";
  return null;
}

/** The generation summary the confirm step reviews; its token is what the run confirms. */
function GenerationSummary({ academyId, version, value, levelNames }: { academyId: string; version: number; value: string; levelNames: Record<string, string> }) {
  const preview = useQuery({
    queryKey: previewKey(academyId, version, value), retry: false, staleTime: 0,
    queryFn: async () => {
      const response = await previewStudentCodeGeneration({ academyId, ...scopeOf(value), options: DEFAULT_GENERATION_OPTIONS });
      if (!response.ok) throw new Error(response.message);
      return response.data;
    },
  });
  if (preview.isPending) return <p role="status" className="px-3 py-2 text-sm text-muted-foreground">Checking students…</p>;
  if (preview.isError) return <p role="alert" className="px-3 py-2 text-sm text-destructive">{preview.error.message}</p>;
  const problem = blocker(preview.data, levelNames);
  const examples = preview.data.patterns.flatMap(pattern => pattern.examples).slice(0, 2);
  return <div className="px-3 py-2 text-sm">
    <p className="font-medium">{preview.data.missing.toLocaleString("en")} of {preview.data.targets.toLocaleString("en")} students need a code</p>
    {examples.length > 0 && <p className="font-mono text-xs text-muted-foreground">e.g. {examples.join(", ")}</p>}
    {problem && <p role="alert" className="mt-1 text-destructive">{problem}</p>}
  </div>;
}

async function invalidate(queryClient: QueryClient, academyId: string) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["student-codes", academyId] }),
    queryClient.invalidateQueries({ queryKey: [...studentsRootKey(academyId), "list"] }),
  ]);
}

/** Generating missing student codes from the search menu, for managers of academies with codes on. The database decides. */
export function useStudentCodeCommands(academy: AcademyEntry | null, userId: string | undefined, enabled: boolean): StructuredCommand[] {
  const academyId = academy?.id ?? "";
  const queryClient = useQueryClient();
  const ready = enabled && !!academy && !!userId && isAcademyManager(academy.role);
  const settings = useQuery({ queryKey: studentCodeQueryKeys.settings(userId ?? "", academyId), queryFn: ({ signal }) => fetchStudentCodeSettings(academyId, signal), staleTime: 30_000, enabled: ready });
  const on = ready && !!settings.data?.enabled;
  const structure = useQuery({ queryKey: structureQueryKey(academyId), queryFn: () => loadStructure(academyId), enabled: on });
  const groups = useQuery({ queryKey: groupListQueryKey(academyId, false), queryFn: () => loadGroups(academyId), enabled: on });

  return useMemo(() => {
    if (!academy || !on || !settings.data) return [];
    const version = settings.data.version, levelNames = structure.data?.levelNames ?? {};
    const label = (values: ArgValues) => values.for === "all" ? "all students" : values.for?.startsWith("levels:") ? levelNames[values.for.slice(7)] ?? "the level"
      : groups.data?.groups.find(group => `groups:${group.id}` === values.for)?.name ?? "the group";
    return [{
      id: "codes-generate", name: "generate student codes", title: "Generate student codes", keywords: "student codes generate ids numbers", submitLabel: "Generate codes",
      args: [{ name: "for", label: "For", kind: "choice", choices: () => structure.data && groups.data && [
        { value: "all", label: "All students" },
        ...structure.data.levels.map(level => ({ value: `levels:${level.level_id}`, label: levelNames[level.level_id] ?? level.level_id, detail: "Level" })),
        ...groups.data.groups.filter(group => !group.archived_at).map(group => ({ value: `groups:${group.id}`, label: group.name, detail: "Group" })),
      ] }],
      preview: values => values.for ? <GenerationSummary academyId={academy.id} version={version} value={values.for} levelNames={levelNames} /> : null,
      run: async values => {
        // Confirms exactly the summary shown above; a changed scope or settings is rejected as stale.
        const preview = queryClient.getQueryData<GenerationPreview>(previewKey(academy.id, version, values.for));
        if (!preview) return { ok: false, message: "Wait for the summary, then try again." };
        const problem = blocker(preview, levelNames);
        if (problem) return { ok: false, message: problem };
        const response = await generateStudentCodes({ academyId: academy.id, ...scopeOf(values.for), options: preview.options, expectedVersion: preview.settingsVersion, previewToken: preview.token, requestKey: newRequestKey() })
          .catch(() => null);
        if (!response || (!response.ok && response.code === "unavailable")) return { ok: false, message: "Couldn’t confirm the codes were generated. Check the students list before trying again." };
        await invalidate(queryClient, academy.id);
        if (!response.ok) return { ok: false, message: response.message };
        const { assigned } = response.data;
        return { ok: true, message: assigned === 0 ? "No codes were missing." : `Generated ${assigned.toLocaleString("en")} ${assigned === 1 ? "code" : "codes"} for ${label(values)}.`, href: `/${academy.slug}/students` };
      },
    } satisfies StructuredCommand];
  }, [academy, on, settings.data, structure.data, groups.data, queryClient]);
}
