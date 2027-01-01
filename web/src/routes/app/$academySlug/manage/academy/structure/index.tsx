import { SettingsPage } from "@/routes/-components/settings-page";
import { YearLearningSettings, yearLearningOptions } from "@/modules/academies/years";
import { QueryGate } from "@/components/shared/query-gate";
import { createFileRoute } from "@tanstack/react-router";
import { AcademyStructurePage } from "@/modules/academies/structure";
import { AcademyStructureSkeleton } from "@/modules/academies/structure/components/skeleton";
import { AcademyGate } from "@/modules/auth";
import { loadAcademyStructure } from "@/routes/-functions/staff";

function Page() {
  const result = Route.useLoaderData();
  const { academySlug } = Route.useParams();
  if (!result) return null;
  // The structure arrives with the route; the year row waits here so both sections appear together.
  return <SettingsPage title="Structure"><AcademyGate>{academy => (
    <QueryGate queries={[yearLearningOptions(academy.id)]} fallback={<AcademyStructureSkeleton />}>
      <YearLearningSettings /><AcademyStructurePage slug={academySlug} initial={result.structure} />
    </QueryGate>
  )}</AcademyGate></SettingsPage>;
}

function Pending() { return <SettingsPage title="Structure"><AcademyStructureSkeleton /></SettingsPage>; }

export const Route = createFileRoute("/app/$academySlug/manage/academy/structure/")({
  loader: async ({ params, parentMatchPromise }) => (await parentMatchPromise).loaderData?.status === "ok" ? loadAcademyStructure({ data: params.academySlug }) : null,
  pendingComponent: Pending, pendingMs: 0, component: Page,
});
