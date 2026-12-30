import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";

import { QueryGate } from "@/components/shared/query-gate";
import type { SettingsSection } from "@/lib/routing";
import { AccountSettings } from "@/modules/account";
import { AcademyOwnership, AcademyOwnershipSkeleton, AcademyProfileSettings, AcademyProfileSkeleton } from "@/modules/academies/profile";
import { AcademyStructurePage, AcademyStructureSkeleton } from "@/modules/academies/structure";
import { YearLearningSettings, yearLearningOptions } from "@/modules/academies/years";
import { AcademyGate } from "@/modules/auth";
import { CouponsPage } from "@/modules/content";
import { ParentNotificationsPage } from "@/modules/family";
import { MembershipPage, TeamPage } from "@/modules/staff";
import { StudentBookingSettings, StudentCodesSection, StudentEnrollmentPage, StudentRegistrations, StudentSettingsGate } from "@/modules/students";
import { loadAcademyProfile, loadAcademyStructure } from "@/routes/-functions/staff";

import { SettingsPage } from "./settings-page";

/**
 * Reads what these sections used to receive from their route loaders. Pages still call `router.refresh()` after a
 * save, so a finished router load refreshes this data too.
 */
function useSectionData<T>(key: readonly unknown[], read: () => Promise<T>) {
  const router = useRouter();
  const client = useQueryClient();
  const query = useQuery({ queryKey: key, queryFn: read, staleTime: 0 });
  const id = JSON.stringify(key);
  useEffect(() => router.subscribe("onResolved", () => void client.invalidateQueries({ queryKey: JSON.parse(id) })), [router, client, id]);
  return query;
}

function Profile({ slug }: { slug: string }) {
  const query = useSectionData(["settings", "academy-profile", slug], () => loadAcademyProfile({ data: slug }));
  return <SettingsPage title="Profile">{query.data ? <AcademyProfileSettings profile={query.data.profile} /> : query.isError ? <AcademyProfileSettings profile={null} /> : <AcademyProfileSkeleton />}</SettingsPage>;
}

function Ownership({ slug }: { slug: string }) {
  const query = useSectionData(["settings", "academy-profile", slug], () => loadAcademyProfile({ data: slug }));
  return <SettingsPage title="Ownership">{query.data ? <AcademyOwnership profile={query.data.profile} /> : <AcademyOwnershipSkeleton />}</SettingsPage>;
}

function Structure({ slug }: { slug: string }) {
  const query = useSectionData(["settings", "academy-structure", slug], () => loadAcademyStructure({ data: slug }));
  return <SettingsPage title="Structure">{query.data ? <AcademyGate>{academy => (
    // The year row waits here so both sections appear together.
    <QueryGate queries={[yearLearningOptions(academy.id)]} fallback={<AcademyStructureSkeleton />}>
      <YearLearningSettings /><AcademyStructurePage slug={slug} initial={query.data.structure} />
    </QueryGate>
  )}</AcademyGate> : <AcademyStructureSkeleton />}</SettingsPage>;
}

/** One settings section, rendered inside the settings panel over the current staff page. */
export function SettingsSectionContent({ section, slug }: { section: SettingsSection; slug: string }) {
  switch (section) {
    case "academy": return <Profile slug={slug} />;
    case "academy/structure": return <Structure slug={slug} />;
    case "ownership": return <Ownership slug={slug} />;
    case "team": return <TeamPage />;
    case "enrollment": return <SettingsPage title="Students"><StudentSettingsGate><StudentEnrollmentPage /><StudentCodesSection /><StudentBookingSettings /></StudentSettingsGate></SettingsPage>;
    case "bookings": return <SettingsPage title="Registrations"><StudentRegistrations /></SettingsPage>;
    case "access": return <SettingsPage title="Coupons"><CouponsPage /></SettingsPage>;
    case "notifications": return <SettingsPage title="Parent notifications"><ParentNotificationsPage /></SettingsPage>;
    case "membership": return <SettingsPage title="Membership"><MembershipPage /></SettingsPage>;
    case "account": return <AccountSettings staff page="profile" />;
    case "preferences": return <AccountSettings staff page="preferences" />;
    case "security": return <AccountSettings staff page="security" />;
  }
}
