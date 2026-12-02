import { createFileRoute } from "@tanstack/react-router";
import { AdminCustomerDetailView } from "@/modules/admin";

function AdminCustomerDetailPage() {
  const { academyId } = Route.useParams();
  return <AdminCustomerDetailView academyId={academyId} />;
}

export const Route = createFileRoute("/admin/customers/$academyId")({
  head: () => ({ meta: [{ title: "Customer · Edra Admin" }] }),
  component: AdminCustomerDetailPage,
});
