import { lazy, Suspense } from "react";
import { NoteProvider } from "@/modules/notes/provider";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { BreadcrumbTitleProvider } from "@/components/shared/breadcrumb-title";
import { ScopedAcademyProvider } from "@/modules/auth/components/provider";
import { SuspendedAccess } from "@/modules/auth/components/suspended-access";
import { PortalHeader } from "@/modules/navigation/components/header";
import { StaffSidebar } from "@/modules/navigation/components/staff-sidebar";
import { useRememberSettingsBackground } from "@/modules/navigation/use-settings-background";
import { useSettingsSection } from "@/lib/navigation";
import { ConcernPanelProvider } from "@/modules/concerns/shell";
import { NotificationCenter } from "@/modules/notifications/shell";
import { AnnouncementComposerProvider } from "@/modules/announcements/shell";
import { loadStaffAcademy } from "@/routes/-functions/staff";
import { StaffEntitySheets } from "@/routes/-components/entity-sheets";

const SettingsOverlay = lazy(() => import("@/modules/navigation/components/settings-overlay").then((m) => ({ default: m.SettingsOverlay })));
const SettingsSectionContent = lazy(() => import("@/routes/-components/settings-sections").then((m) => ({ default: m.SettingsSectionContent })));

/**
 * The page, and Settings over it when a section is open; the page stays mounted underneath. The router keeps the
 * section in `?settings=` while the address bar is masked as `/{slug}/manage/…`.
 */
function AcademyContent({ slug }: { slug: string }) {
  const section = useSettingsSection();
  useRememberSettingsBackground(section === null);
  return (
    <>
      {/* Icon collapse keeps its gap, so the inset needs no extra left margin; this keeps the rail's padding even on both sides. */}
      <SidebarInset className="min-h-0 overflow-y-auto overscroll-none md:peer-data-[collapsible=icon]:ml-0!">
        <PortalHeader portal="staff" />
        <div className="flex flex-1 flex-col"><Outlet /></div>
      </SidebarInset>
      {section && <Suspense fallback={null}><SettingsOverlay section={section}><SettingsSectionContent key={section} section={section} slug={slug} /></SettingsOverlay></Suspense>}
    </>
  );
}

function AcademyLayout() {
  const result = Route.useLoaderData();
  if (result.status === "suspended") return <SuspendedAccess academyName={result.academyName} retryHref={result.retryHref} otherAcademies={result.otherAcademies} />;
  const { academy, defaultOpen } = result;
  return (
    <ScopedAcademyProvider academy={academy}>
      {/* The sidebar's search menu and the concern panel's record cards open entity sheets too, so they share the stack and its route guard. */}
      <NoteProvider key={academy.id} academyId={academy.id}>
        <StaffEntitySheets academy={academy}>
          <ConcernPanelProvider>
            <AnnouncementComposerProvider>
              <SidebarProvider defaultOpen={defaultOpen} className="h-svh min-h-0 overflow-hidden"
                style={{ "--sidebar-width": "calc(var(--spacing) * 68)", "--header-height": "calc(var(--spacing) * 16)" } as React.CSSProperties}>
                <StaffSidebar />
                <BreadcrumbTitleProvider>
                  <AcademyContent slug={academy.slug} />
                </BreadcrumbTitleProvider>
              </SidebarProvider>
            </AnnouncementComposerProvider>
            <NotificationCenter />
          </ConcernPanelProvider>
        </StaffEntitySheets>
      </NoteProvider>
    </ScopedAcademyProvider>
  );
}
export const Route = createFileRoute("/app/$academySlug")({ loader: ({ params }) => loadStaffAcademy({ data: params.academySlug }), shouldReload: ({ cause }) => cause !== "stay", component: AcademyLayout });
