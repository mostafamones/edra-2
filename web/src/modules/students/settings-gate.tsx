import type { ReactNode } from "react";
import { useQueries } from "@tanstack/react-query";

import { Skeleton } from "@/components/ui/skeleton";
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
  const pending = useQueries({
    queries: [
      enrollmentSettingsOptions(academyId),
      bookingSettingsOptions(academyId),
      studentCodeSettingsOptions(userId, academyId),
      { queryKey: structureQueryKey(academyId), queryFn: () => loadStructure(academyId) },
    ],
    // Each section shows its own error; the gate only waits.
    combine: (results) => results.some((result) => result.isPending),
  });
  if (pending) {
    return (
      <div role="status" aria-label="Loading student settings" className="flex flex-col gap-8">
        <Skeleton className="h-40 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
        <Skeleton className="h-32 w-full rounded-lg" />
      </div>
    );
  }
  return children;
}
