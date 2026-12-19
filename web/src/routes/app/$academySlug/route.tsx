import { NoteProvider } from "@/modules/notes/provider";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { BreadcrumbTitleProvider } from "@/components/shared/breadcrumb-title";
import { ScopedAcademyProvider } from "@/modules/auth/components/provider";
import { SuspendedAccess } from "@/modules/auth/components/suspended-access";
import { PortalHeader } from "@/modules/navigation/components/header";
import { StaffSidebar } from "@/modules/navigation/components/staff-sidebar";
import { ConcernPanelProvider } from "@/modules/concerns";
import { NotificationCenter } from "@/modules/notifications";
import { AnnouncementComposerProvider } from "@/modules/announcements";
import { loadStaffAcademy } from "@/routes/-functions/staff";
import { StaffEntitySheets } from "@/routes/-components/entity-sheets";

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
                  {/* Icon collapse keeps its gap, so the inset needs no extra left margin; this keeps the rail's padding even on both sides. */}
                  <SidebarInset className="min-h-0 overflow-y-auto overscroll-none md:peer-data-[collapsible=icon]:ml-0!">
                    <PortalHeader portal="staff" />
                    <div className="flex flex-1 flex-col"><Outlet /></div>
                  </SidebarInset>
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
