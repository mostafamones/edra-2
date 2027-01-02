import type { ReactNode } from "react";

import { QueryGate } from "@/components/shared/query-gate";
import { AcademyGate, useAuth } from "@/modules/auth";
import { loadStructure, structureQueryKey } from "@/modules/groups";

import { bookingSettingsOptions } from "./booking/options";
import { studentCodeSettingsOptions } from "./codes/queries";
import { enrollmentSettingsOptions } from "./enrollment/options";
import { StudentSettingsSkeleton } from "./settings-skeleton";

export { StudentSettingsSkeleton } from "./settings-skeleton";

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
