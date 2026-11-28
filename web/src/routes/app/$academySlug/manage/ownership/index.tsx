import { AcademyPending } from "@/routes/-components/academy-pending";
import { SettingsPage } from "@/routes/-components/settings-page";
import { createFileRoute } from "@tanstack/react-router";
import { AcademyOwnership } from "@/modules/academies/profile";
import { loadAcademyProfile } from "@/routes/-functions/staff";

function Page() {
  const result = Route.useLoaderData();
  if (!result) return null;
  return <SettingsPage title="Ownership"><AcademyOwnership profile={result.profile} /></SettingsPage>;
}
export const Route = createFileRoute("/app/$academySlug/manage/ownership/")({
  loader: async ({ params, parentMatchPromise }) => (await parentMatchPromise).loaderData?.status === "ok" ? loadAcademyProfile({ data: params.academySlug }) : null,
  pendingComponent: AcademyPending, pendingMs: 0, component: Page,
});
