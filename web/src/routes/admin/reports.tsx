import { createFileRoute } from "@tanstack/react-router";
import { AdminReportsView } from "@/modules/admin";

export const Route = createFileRoute("/admin/reports")({
  head: () => ({ meta: [{ title: "Reports · Edra Admin" }] }),
  component: AdminReportsView,
});
