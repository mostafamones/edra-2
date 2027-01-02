import { SettingsSkeleton, SkeletonGroup, SkeletonRow } from "@/components/shared/settings-skeleton";

/** Online enrollment, Student codes and Booking form, in the order the page renders them. */
export function StudentSettingsSkeleton() {
  return (
    <SettingsSkeleton label="Loading student settings">
      <SkeletonGroup title="w-32">
        <SkeletonRow title="w-36" description="w-72" control="mr-1.5 h-4.5 w-8 rounded-full" />
        <SkeletonRow title="w-24" description="w-48" control="h-8 w-60 sm:w-92" />
      </SkeletonGroup>
      <SkeletonGroup title="w-28">
        <SkeletonRow title="w-32" description="w-80" control="mr-1.5 h-4.5 w-8 rounded-full" />
        <SkeletonRow title="w-28" description="w-64" control="h-8 w-24" />
        <SkeletonRow title="w-28" description="w-72" control="h-8 w-20" />
      </SkeletonGroup>
      <SkeletonGroup title="w-28">
        <SkeletonRow title="w-36" description="w-72" control="mr-1.5 h-4.5 w-8 rounded-full" />
        <SkeletonRow title="w-24" description="w-60" control="h-8 w-60 sm:w-92" />
        <SkeletonRow title="w-28" description="w-72" control="h-8 w-24" />
        <SkeletonRow title="w-24" description="w-80" control="h-8 w-36" />
        <SkeletonRow title="w-32" description="w-56" control="h-8 w-24" />
        <SkeletonRow title="w-60" description="w-64" control="mr-1.5 h-4.5 w-8 rounded-full" />
      </SkeletonGroup>
    </SettingsSkeleton>
  );
}
