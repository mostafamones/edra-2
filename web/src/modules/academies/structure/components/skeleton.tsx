import { Skeleton } from "@/components/ui/skeleton";
import { SettingsSkeleton, SkeletonGroup, SkeletonHeader, SkeletonRow } from "@/components/shared/settings-skeleton";

/** The Structure page: its academic year row over both stages of levels. */
export function AcademyStructureSkeleton() {
  return (
    <SettingsSkeleton label="Loading academic structure">
      <SkeletonGroup title="w-28"><SkeletonRow title="w-44" control="h-8 w-24" /></SkeletonGroup>
      <LevelsSkeleton />
    </SettingsSkeleton>
  );
}

export function LevelsSkeleton() {
  return ["w-24", "w-20"].map(title => (
    <div key={title} className="flex flex-col gap-2">
      <SkeletonHeader title={title} />
      {[0, 1, 2].map(level => (
        <div key={level} className="flex min-h-14 items-center justify-between gap-3 rounded-lg bg-muted/50 px-4 py-2">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-8 w-16" />
        </div>
      ))}
    </div>
  ));
}
