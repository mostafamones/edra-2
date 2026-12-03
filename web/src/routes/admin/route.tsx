import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AdminAccessDeniedView, AdminShell } from "@/modules/admin";
import { loadAdminShell } from "@/routes/-functions/admin";

function AdminLayout() {
  const result = Route.useLoaderData();
  if (result.status === "denied") {
    return <AdminAccessDeniedView reason={result.reason} />;
  }
  return (
    <AdminShell access={result.access} defaultOpen={result.defaultOpen}>
      <Outlet />
    </AdminShell>
  );
}

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Edra Admin" }] }),
  loader: ({ location }) => loadAdminShell({ data: location.publicHref.split("#", 1)[0] }),
  shouldReload: () => true,
  component: AdminLayout,
});
