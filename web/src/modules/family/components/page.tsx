import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { SectionHeader } from "@/components/shared/section-header";
import { SettingsSkeleton, SkeletonGroup, SkeletonHeader, SkeletonRow, SkeletonTable } from "@/components/shared/settings-skeleton";
import { isAcademyManager, type AcademyEntry } from "@/modules/academies";
import { AcademyGate } from "@/modules/auth";

import { MessageLog, messageLogOptions } from "./message-log";
import { DeliverySettings, messageSettingsOptions } from "./settings";

/** Parent notifications: delivery readiness for managers, then the message log every staff role can see. */
export function ParentNotificationsPage() {
  return <AcademyGate>{academy => <Page key={academy.id} academy={academy} />}</AcademyGate>;
}

function Page({ academy }: { academy: AcademyEntry }) {
  const manager = isAcademyManager(academy.role);
  // Both sections wait for each other so the page appears as one.
  const settings = useQuery({ ...messageSettingsOptions(academy.id), enabled: manager });
  const log = useInfiniteQuery(messageLogOptions(academy.id));
  if ((manager && settings.isPending) || log.isPending) return <ParentNotificationsSkeleton manager={manager} />;
  return (
    <>
      {manager && <DeliverySettings academy={academy} />}
      <section className="flex flex-col gap-2">
        <SectionHeader as="h2" size="base" title="Message log" />
        <MessageLog academy={academy} />
      </section>
    </>
  );
}

function ParentNotificationsSkeleton({ manager }: { manager: boolean }) {
  return (
    <SettingsSkeleton label="Loading parent notifications">
      {manager && (
        <SkeletonGroup title="w-36">
          <SkeletonRow title="w-32" description="w-56" control="h-5 w-20 rounded-sm" />
          <SkeletonRow title="w-16" description="w-48" control="h-5 w-12 rounded-sm" />
        </SkeletonGroup>
      )}
      <div className="flex flex-col gap-2">
        <SkeletonHeader title="w-24" />
        <SkeletonTable columns={[
          { label: "Student", width: "w-32" }, { label: "Update", width: "w-28" },
          { label: "Status", width: "w-16" }, { label: "Created", width: "w-28" },
        ]} />
      </div>
    </SettingsSkeleton>
  );
}
