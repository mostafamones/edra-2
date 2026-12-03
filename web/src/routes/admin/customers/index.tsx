import { createFileRoute } from "@tanstack/react-router";
import { AdminCustomersView } from "@/modules/admin";

export const Route = createFileRoute("/admin/customers/")({
  head: () => ({ meta: [{ title: "Customers · Edra Admin" }] }),
  component: AdminCustomersView,
});
