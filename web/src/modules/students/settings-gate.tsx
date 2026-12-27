import type { ReactNode } from "react";

import { QueryGate } from "@/components/shared/query-gate";
import { SettingsSkeleton, SkeletonGroup, SkeletonRow } from "@/components/shared/settings-skeleton";
import { AcademyGate, useAuth } from "@/modules/auth";
import { loadStructure, structureQueryKey } from "@/modules/groups";

import { bookingSettingsOptions } from "./booking/options";
import { studentCodeSettingsOptions } from "./codes/queries";
import { enrollmentSettingsOptions } from "./enrollment/options";

/** Holds the Students settings page until every section's data has answered, so sections appear together. */
export function StudentSettingsGate({ children }: { children: ReactNode }) {
  return <AcademyGate>{(academy) => <Gate academyId={academy.id}>{children}</Gate>}</AcademyGate>;
}

function Gate({ academyId, children }: { academyId: string; children: ReactNode }) {
  const userId = useAuth().user?.id ?? "";
  return (
    <QueryGate fallback={<StudentSettingsSkeleton />} queries={[
      enrollmentSettingsOptions(academyId),
      bookingSettingsOptions(academyId),
      studentCodeSettingsOptions(userId, academyId),
      { queryKey: structureQueryKey(academyId), queryFn: () => loadStructure(academyId) },
    ]}>{children}</QueryGate>
  );
}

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
