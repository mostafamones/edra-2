import { AlertRetry } from "@/components/shared/alert-retry";
import { useQuery } from "@tanstack/react-query";

import { AudienceFields } from "@/components/shared/assessment/audience";
import { SectionHeader } from "@/components/shared/section-header";
import { Skeleton } from "@/components/ui/skeleton";
import { groupListQueryKey, loadGroups, loadStructure, structureQueryKey } from "@/modules/groups";

export function QuickAudience({ academyId, yearId, disabled, optional }: { academyId: string; yearId: string; disabled: boolean; optional: boolean }) {
  const structure = useQuery({ queryKey: structureQueryKey(academyId), queryFn: () => loadStructure(academyId) });
  const groups = useQuery({ queryKey: groupListQueryKey(academyId, false), queryFn: () => loadGroups(academyId) });
  const heading = <SectionHeader title="Audience" />;
  if (structure.isError || groups.isError) return <section className="space-y-4">{heading}<div role="alert" className="space-y-2"><p>Couldn’t load audience options.</p><AlertRetry onClick={() => { void structure.refetch(); void groups.refetch(); }} label="Retry audience" source="assessments/components/quick-audience" /></div></section>;
  if (!structure.data || !groups.data) return <section className="space-y-4">{heading}<Skeleton className="h-20" /></section>;
  return <section><AudienceFields idPrefix="quick-audience" levelTrackClassName="gap-2" levels={structure.data.levels} tracks={structure.data.tracks} levelNames={structure.data.levelNames}
    groups={groups.data.year?.id === yearId ? groups.data.groups : []} disabled={disabled} optional={optional} title="Audience" /></section>;
}
